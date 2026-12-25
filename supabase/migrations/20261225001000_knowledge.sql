-- The company's knowledge library: approved claims, slides, references, documents, brand rules and notes,
-- reused by people and by the agents. Approval and retirement go through one function that checks the role.
create or replace function public.knowledge_fts(t text, b text, p text, a text, g text[]) returns tsvector
language sql immutable as $$ select to_tsvector('english'::regconfig, t || ' ' || left(b, 20000) || ' ' || p || ' ' || a || ' ' || coalesce(array_to_string(g, ' '), '')) $$;

create table public.knowledge_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  kind text not null check (kind in ('claim', 'slide', 'reference', 'document', 'brand_rule', 'note')),
  title text not null check (length(title) between 1 and 300),
  body text not null default '' check (length(body) <= 200000),   -- claim wording, rule, note, or a document's text
  passage text not null default '' check (length(passage) <= 4000), -- the exact source passage that supports a claim
  source jsonb,                                                     -- an engine Record: the reference a claim or reference item is
  slide jsonb,                                                      -- a slide spec and the records it cites
  avoid text[] not null default '{}',                               -- words a brand rule bans
  product text not null default '',
  area text not null default '',
  tags text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  approval_code text,
  approved_by uuid references auth.users,
  approved_at timestamptz,
  expires_on date,
  origin jsonb not null default '{}',                               -- project, deck and version it came from
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  fts tsvector generated always as (public.knowledge_fts(title, body, product, area, tags)) stored
);
create index knowledge_org on public.knowledge_items (org_id, kind, status);
create index knowledge_fts on public.knowledge_items using gin (fts);
alter table public.knowledge_items enable row level security;
create policy "see" on public.knowledge_items for select using (is_member(org_id));
create policy "add" on public.knowledge_items for insert with check (has_perm(org_id, 'edit') and created_by = auth.uid() and status = 'draft');
create policy "edit" on public.knowledge_items for update using (has_perm(org_id, 'edit')) with check (has_perm(org_id, 'edit'));
create policy "delete" on public.knowledge_items for delete using ((created_by = auth.uid() and status = 'draft') or has_perm(org_id, 'users'));

-- Plain updates can't change the approval fields; editing an approved item's content sends it back to draft.
create or replace function public.knowledge_guard() returns trigger language plpgsql as $$
begin
  if current_setting('lm.knowledge_status', true) = 'on' then new.updated_at := now(); return new; end if;
  new.status := old.status; new.approval_code := old.approval_code; new.approved_by := old.approved_by; new.approved_at := old.approved_at;
  new.org_id := old.org_id; new.created_by := old.created_by; new.created_at := old.created_at;
  if old.status = 'approved' and (new.body, new.passage, new.title, new.source, new.slide, new.avoid) is distinct from (old.body, old.passage, old.title, old.source, old.slide, old.avoid) then
    new.status := 'draft'; new.approval_code := null; new.approved_by := null; new.approved_at := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger knowledge_guard before update on public.knowledge_items for each row execute function public.knowledge_guard();

create table public.knowledge_events (
  id bigint generated always as identity primary key,
  item_id uuid not null references public.knowledge_items on delete cascade,
  actor uuid not null default auth.uid() references auth.users,
  actor_name text not null default '',
  kind text not null check (kind in ('created', 'edited', 'approved', 'retired', 'restored', 'used')),
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index knowledge_events_item on public.knowledge_events (item_id, at desc);
alter table public.knowledge_events enable row level security;
create policy "see" on public.knowledge_events for select using (exists (select 1 from knowledge_items k where k.id = item_id and is_member(k.org_id)));
create policy "add own" on public.knowledge_events for insert with check (actor = auth.uid() and exists (select 1 from knowledge_items k where k.id = item_id and is_member(k.org_id)));

-- Items picked for a project; the agents get these first.
create table public.project_knowledge (
  project_id uuid not null references public.projects on delete cascade,
  item_id uuid not null references public.knowledge_items on delete cascade,
  added_by uuid references auth.users default auth.uid(),
  added_at timestamptz not null default now(),
  primary key (project_id, item_id)
);
alter table public.project_knowledge enable row level security;
create policy "see" on public.project_knowledge for select using (can_see_project(project_id));
create policy "add" on public.project_knowledge for insert with check (can_edit_project(project_id) and exists (select 1 from knowledge_items k join projects p on p.org_id = k.org_id where k.id = item_id and p.id = project_id));
create policy "remove" on public.project_knowledge for delete using (can_edit_project(project_id));

create or replace function public.set_knowledge_status(p_item uuid, p_status text, p_code text default null, p_expires date default null) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select org_id into o from knowledge_items where id = p_item;
  if o is null then raise exception 'item not found'; end if;
  if p_status = 'approved' then
    if not (has_perm(o, 'approveMed') or has_perm(o, 'approveMlr')) then raise exception 'Your role can''t approve library items'; end if;
  elsif p_status in ('retired', 'draft') then
    if not (has_perm(o, 'approveMed') or has_perm(o, 'approveMlr') or has_perm(o, 'users')) then raise exception 'Your role can''t retire library items'; end if;
  else raise exception 'unknown status'; end if;
  perform set_config('lm.knowledge_status', 'on', true);
  update knowledge_items set status = p_status,
    approval_code = case when p_status = 'approved' then nullif(trim(coalesce(p_code, '')), '') else approval_code end,
    approved_by = case when p_status = 'approved' then auth.uid() else approved_by end,
    approved_at = case when p_status = 'approved' then now() else approved_at end,
    expires_on = case when p_status = 'approved' then coalesce(p_expires, expires_on) else expires_on end
  where id = p_item;
  perform set_config('lm.knowledge_status', 'off', true);
end $$;
revoke all on function public.set_knowledge_status(uuid, text, text, date) from public, anon;
grant execute on function public.set_knowledge_status(uuid, text, text, date) to authenticated;
revoke all on function public.knowledge_guard() from public, anon, authenticated;
