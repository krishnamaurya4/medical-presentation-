-- Versions carry an approval status and a summary of what changed; every change to a deck leaves a trail.
alter table public.deck_versions add column status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'changes_requested'));
alter table public.deck_versions add column summary jsonb not null default '{}';
alter table public.deck_versions add column submitted_at timestamptz;

-- Append-only trail. People add their own events; nobody edits or deletes them, except merging their own
-- edit session within ten minutes so autosave doesn't flood the trail.
create table public.deck_events (
  id bigint generated always as identity primary key,
  deck_id uuid not null references public.decks on delete cascade,
  actor uuid not null default auth.uid() references auth.users,
  actor_name text not null default '',
  kind text not null check (kind in ('edit', 'version', 'submit', 'approve', 'changes_requested', 'restore', 'ai_edit', 'chat', 'comment', 'export')),
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index deck_events_deck on public.deck_events (deck_id, at desc);
alter table public.deck_events enable row level security;
create policy "see" on public.deck_events for select using (can_see_project(deck_project(deck_id)));
create policy "add own" on public.deck_events for insert with check (actor = auth.uid() and can_see_project(deck_project(deck_id)));
create policy "merge own edit session" on public.deck_events for update
  using (actor = auth.uid() and kind = 'edit' and at > now() - interval '10 minutes')
  with check (actor = auth.uid() and kind = 'edit');

-- Status changes go through one function that checks the role for each step.
create or replace function public.set_version_status(p_deck uuid, p_version int, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid; pr uuid;
begin
  select d.project_id, p.org_id into pr, o from decks d join projects p on p.id = d.project_id where d.id = p_deck;
  if pr is null then raise exception 'deck not found'; end if;
  if p_status = 'submitted' then
    if not can_edit_project(pr) then raise exception 'Your role can''t send versions for approval'; end if;
    update deck_versions set status = 'submitted', submitted_at = now() where deck_id = p_deck and version = p_version and status in ('draft', 'changes_requested');
  elsif p_status in ('approved', 'changes_requested') then
    if not (has_perm(o, 'approveMed') or has_perm(o, 'approveMlr')) or not can_see_project(pr) then raise exception 'Your role can''t approve'; end if;
    update deck_versions set status = p_status where deck_id = p_deck and version = p_version;
  else
    raise exception 'unknown status';
  end if;
end $$;
revoke all on function public.set_version_status(uuid, int, text) from public, anon;
grant execute on function public.set_version_status(uuid, int, text) to authenticated;
