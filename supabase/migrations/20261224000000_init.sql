-- LuminaMed AI: first schema. Every table belongs to an organisation, and row-level security
-- lets a user see only their organisation's rows, narrowed by role permissions.

create extension if not exists "pgcrypto";

-- Organisations (white-label: each has its own name, logo and colours)
create table public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tagline text default '',
  logo_path text,                 -- storage path in the "brand" bucket
  brand_main text default '#0d5c63',
  brand_accent text default '#ff6b4a',
  brand_on_slides boolean default false,
  created_at timestamptz default now()
);

-- Roles are per organisation and can be renamed. permissions is a set of flags:
-- viewAll create agents edit approveMed approveMlr export paid users brand templates integ prompts
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  key text not null,              -- admin, lead, med, mlr, contrib, viewer, or custom
  name text not null,             -- what the org calls it, e.g. "Head of Medical"
  permissions text[] not null default '{}',
  unique (org_id, key)
);

create table public.members (
  org_id uuid not null references public.orgs on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role_id uuid not null references public.roles,
  team text default '',
  display_name text default '',
  created_at timestamptz default now(),
  primary key (org_id, user_id)
);

-- Helper functions used by the policies
create or replace function public.is_member(o uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where org_id = o and user_id = auth.uid())
$$;

create or replace function public.has_perm(o uuid, p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m join roles r on r.id = m.role_id
                 where m.org_id = o and m.user_id = auth.uid() and p = any (r.permissions))
$$;

-- Workspace content
create table public.folders (           -- project folders: area > study, any depth
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  parent_id uuid references public.folders on delete cascade,
  name text not null,
  created_at timestamptz default now()
);

create table public.projects (          -- one study or one deck = one project
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  folder_id uuid references public.folders on delete set null,
  name text not null,
  industry text default 'Pharma',       -- Pharma, CRO, CME, Hospital
  study text default '',
  team text default '',
  status text default 'Draft',          -- Draft, Research, Writing, Medical review, MLR review, Approved, Archived
  brief jsonb default '{}',             -- objective, audience, country, cut-off, approved indications, scope rules
  template_id uuid,
  confidential boolean default true,    -- keeps the project's data away from free models
  owner_id uuid references auth.users,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index on public.projects (org_id, created_at desc);

create table public.templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  name text not null,
  file_path text not null,              -- storage path in the "templates" bucket
  status text default 'Waiting for approval', -- Learning, Waiting for approval, Approved, Retired
  profile jsonb default '{}',           -- colours, fonts, layouts and the layout map the app learned
  is_default boolean default false,
  created_by uuid references auth.users,
  created_at timestamptz default now()
);
alter table public.projects add constraint projects_template_fk foreign key (template_id) references public.templates on delete set null;

-- Research and evidence
create table public.searches (           -- the search log a reviewer can rerun
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  library text not null,
  query text not null,
  total int,
  retrieved int,
  round int default 1,
  ran_at timestamptz default now()
);

create table public.records (             -- sources found, after de-duplication
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  key text not null,                      -- doi, pmid:..., nct:...
  data jsonb not null,                    -- engine Record
  screen text default 'pending',          -- include, exclude, borderline, pending
  screen_reason text default '',
  access text default 'unknown',          -- free_full_text, abstract_only, paid
  unique (project_id, key)
);

create table public.evidence (            -- extracted findings, each with its exact passage
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  record_id uuid not null references public.records on delete cascade,
  claim text not null,
  passage text not null,
  numbers text[] default '{}',
  review text default 'Waiting',          -- Waiting, Accepted, Rejected
  model text default '',
  created_at timestamptz default now()
);

create table public.reference_collections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  parent_id uuid references public.reference_collections on delete cascade,
  name text not null
);
create table public.reference_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  collection_id uuid references public.reference_collections on delete set null,
  kind text not null,                     -- pdf, link, pubmed, sheet, deck
  title text not null,
  citation jsonb default '{}',
  file_path text,
  citation_checked boolean default false,
  added_by uuid references auth.users,
  created_at timestamptz default now()
);

-- Decks, versions and review
create table public.decks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  outline jsonb default '[]',
  spec jsonb not null default '{}',       -- engine Deck spec: what the editor saves and export reads
  version int not null default 1,
  cite_style text default 'AMA',
  updated_by uuid references auth.users,
  updated_at timestamptz default now()
);
create table public.deck_versions (       -- every save, so any version can be restored or compared
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references public.decks on delete cascade,
  version int not null,
  spec jsonb not null,
  note text default '',
  created_by uuid references auth.users,
  created_at timestamptz default now(),
  unique (deck_id, version)
);
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references public.decks on delete cascade,
  slide_id text not null,
  body text not null,
  resolved boolean default false,
  author_id uuid references auth.users,
  created_at timestamptz default now()
);
create table public.approvals (           -- medical and MLR sign-off, append-only
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references public.decks on delete cascade,
  version int not null,
  step text not null,                     -- medical, mlr, signoff
  decision text not null,                 -- approved, changes_requested
  note text default '',
  approval_code text,                     -- e.g. MLR-2026-1234
  by_user uuid references auth.users,
  at timestamptz default now()
);
create table public.slide_library (       -- MLR-approved slides reused across decks
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  title text not null,
  slide jsonb not null,
  product text default '',
  country text default '',
  approval_code text,
  expires_on date,
  status text default 'Waiting for MLR approval',
  source_deck uuid references public.decks on delete set null,
  created_at timestamptz default now()
);
create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references public.decks on delete cascade,
  version int not null,
  token text not null unique default encode(gen_random_bytes(18), 'base64'),
  audience text not null,                 -- who it's for
  allow_download boolean default false,
  internal_only boolean default true,     -- external links only after MLR approval
  expires_at timestamptz not null,
  created_by uuid references auth.users,
  created_at timestamptz default now()
);
create table public.share_views (
  id bigint generated always as identity primary key,
  link_id uuid not null references public.share_links on delete cascade,
  slide_index int,
  seconds int,
  at timestamptz default now()
);

-- Prompts and settings
create table public.prompts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  title text not null,
  body text not null,
  category text default '',
  status text default 'Team',             -- Personal, Team, Approved
  source text default '',                 -- where an open-source starter came from
  licence text default '',
  owner_id uuid references auth.users,
  created_at timestamptz default now()
);
create table public.model_settings (
  org_id uuid primary key references public.orgs on delete cascade,
  routes jsonb default '{}',              -- task -> model key (engine.llm.router)
  confidential_to_free boolean default false,
  ask_before_run boolean default true,
  limit_per_run_usd numeric default 5
);
create table public.model_calls (         -- cost log per run
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs on delete cascade,
  project_id uuid references public.projects on delete set null,
  task text not null,
  model text not null,
  cost_usd numeric default 0,
  ok boolean default true,
  at timestamptz default now()
);
create table public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs on delete cascade,
  actor uuid references auth.users,
  action text not null,
  target text,
  detail jsonb default '{}',
  at timestamptz default now()
);
-- API keys (OpenRouter, library licences) are never stored in these tables. Keep them in Supabase Vault
-- and read them only from server code.

-- Row-level security
do $$ declare t text; begin
  foreach t in array array['orgs','roles','members','folders','projects','templates','reference_collections','reference_items',
                           'slide_library','prompts','model_settings','model_calls','audit_log']
  loop execute format('alter table public.%I enable row level security', t); end loop;
  foreach t in array array['searches','records','evidence','decks'] loop
    execute format('alter table public.%I enable row level security', t); end loop;
  foreach t in array array['deck_versions','comments','approvals','share_links','share_views'] loop
    execute format('alter table public.%I enable row level security', t); end loop;
end $$;

create policy "members read their org" on public.orgs for select using (is_member(id));
create policy "brand admins edit their org" on public.orgs for update using (has_perm(id, 'brand'));
create policy "members read roles" on public.roles for select using (is_member(org_id));
create policy "user admins manage roles" on public.roles for all using (has_perm(org_id, 'users')) with check (has_perm(org_id, 'users'));
create policy "members read members" on public.members for select using (is_member(org_id));
create policy "user admins manage members" on public.members for all using (has_perm(org_id, 'users')) with check (has_perm(org_id, 'users'));

-- Org-wide content: read by members, written by those with the permission
create policy "read" on public.folders for select using (is_member(org_id));
create policy "write" on public.folders for all using (has_perm(org_id, 'create')) with check (has_perm(org_id, 'create'));
create policy "read" on public.templates for select using (is_member(org_id));
create policy "write" on public.templates for all using (has_perm(org_id, 'templates')) with check (has_perm(org_id, 'templates'));
create policy "read" on public.reference_collections for select using (is_member(org_id));
create policy "write" on public.reference_collections for all using (has_perm(org_id, 'edit')) with check (has_perm(org_id, 'edit'));
create policy "read" on public.reference_items for select using (is_member(org_id));
create policy "write" on public.reference_items for all using (has_perm(org_id, 'edit')) with check (has_perm(org_id, 'edit'));
create policy "read" on public.slide_library for select using (is_member(org_id));
create policy "write" on public.slide_library for all using (has_perm(org_id, 'edit')) with check (has_perm(org_id, 'edit'));
create policy "read" on public.prompts for select using (is_member(org_id) and (status <> 'Personal' or owner_id = auth.uid()));
create policy "write own" on public.prompts for all using (owner_id = auth.uid() or has_perm(org_id, 'prompts'))
  with check (is_member(org_id));
create policy "read" on public.model_settings for select using (is_member(org_id));
create policy "write" on public.model_settings for all using (has_perm(org_id, 'integ')) with check (has_perm(org_id, 'integ'));
create policy "read" on public.model_calls for select using (has_perm(org_id, 'integ'));
create policy "read" on public.audit_log for select using (has_perm(org_id, 'users'));

-- Projects: everyone with viewAll sees all; others see their own team's and their own
create or replace function public.can_see_project(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from projects pr join members m on m.org_id = pr.org_id and m.user_id = auth.uid()
                 where pr.id = p and (has_perm(pr.org_id, 'viewAll') or pr.owner_id = auth.uid() or (pr.team <> '' and pr.team = m.team)))
$$;
create or replace function public.can_edit_project(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select can_see_project(p) and exists (select 1 from projects pr where pr.id = p and has_perm(pr.org_id, 'edit'))
$$;

create policy "see" on public.projects for select using (can_see_project(id));
create policy "create" on public.projects for insert with check (has_perm(org_id, 'create'));
create policy "edit" on public.projects for update using (can_edit_project(id));
create policy "delete" on public.projects for delete using (has_perm(org_id, 'create') and can_edit_project(id));

create policy "see" on public.searches for select using (can_see_project(project_id));
create policy "edit" on public.searches for all using (can_edit_project(project_id)) with check (can_edit_project(project_id));
create policy "see" on public.records for select using (can_see_project(project_id));
create policy "edit" on public.records for all using (can_edit_project(project_id)) with check (can_edit_project(project_id));
create policy "see" on public.evidence for select using (can_see_project(project_id));
create policy "edit" on public.evidence for all using (can_edit_project(project_id)) with check (can_edit_project(project_id));
create policy "see" on public.decks for select using (can_see_project(project_id));
create policy "edit" on public.decks for all using (can_edit_project(project_id)) with check (can_edit_project(project_id));

create or replace function public.deck_project(d uuid) returns uuid language sql stable as $$ select project_id from decks where id = d $$;
create policy "see" on public.deck_versions for select using (can_see_project(deck_project(deck_id)));
create policy "add" on public.deck_versions for insert with check (can_edit_project(deck_project(deck_id)));
create policy "see" on public.comments for select using (can_see_project(deck_project(deck_id)));
create policy "add" on public.comments for insert with check (can_see_project(deck_project(deck_id)) and author_id = auth.uid());
create policy "resolve" on public.comments for update using (can_see_project(deck_project(deck_id)));
create policy "see" on public.approvals for select using (can_see_project(deck_project(deck_id)));
create policy "approve" on public.approvals for insert with check (
  by_user = auth.uid() and exists (select 1 from decks d join projects p on p.id = d.project_id where d.id = deck_id and
    ((step = 'medical' and has_perm(p.org_id, 'approveMed')) or (step = 'mlr' and has_perm(p.org_id, 'approveMlr'))
     or (step = 'signoff' and has_perm(p.org_id, 'create')))));
create policy "see" on public.share_links for select using (can_see_project(deck_project(deck_id)));
create policy "make" on public.share_links for insert with check (exists (select 1 from decks d join projects p on p.id = d.project_id
  where d.id = deck_id and has_perm(p.org_id, 'export')) and (internal_only or exists (select 1 from approvals a where a.deck_id = share_links.deck_id and a.step = 'mlr' and a.decision = 'approved')));
create policy "turn off" on public.share_links for delete using (can_see_project(deck_project(deck_id)));
create policy "see" on public.share_views for select using (exists (select 1 from share_links l where l.id = link_id and can_see_project(deck_project(l.deck_id))));
-- Viewers of a share link record views through a server route with the service role, not through these policies.

-- Default roles for a new organisation
create or replace function public.seed_roles(o uuid) returns void language sql as $$
  insert into roles (org_id, key, name, permissions) values
   (o, 'admin', 'Head / Admin', '{viewAll,create,agents,edit,approveMed,approveMlr,export,paid,users,brand,templates,integ,prompts}'),
   (o, 'lead', 'Project lead', '{viewAll,create,agents,edit,export,paid,templates,integ}'),
   (o, 'med', 'Medical reviewer', '{viewAll,approveMed,edit}'),
   (o, 'mlr', 'MLR reviewer', '{viewAll,approveMlr}'),
   (o, 'contrib', 'Contributor', '{create,agents,edit}'),
   (o, 'viewer', 'Viewer', '{}')
$$;
