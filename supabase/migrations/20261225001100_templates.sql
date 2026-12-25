-- Company PowerPoint templates. Files live in a private storage bucket, one folder per organisation.
insert into storage.buckets (id, name, public, file_size_limit) values ('files', 'files', false, 52428800) on conflict (id) do nothing;

create or replace function public.storage_org(name text) returns uuid language sql immutable as $$
  select case when split_part(name, '/', 1) ~ '^[0-9a-f-]{36}$' then split_part(name, '/', 1)::uuid end $$;

create policy "org members read their files" on storage.objects for select to authenticated
  using (bucket_id = 'files' and is_member(public.storage_org(name)));
create policy "editors add files" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and has_perm(public.storage_org(name), 'edit'));
create policy "editors remove files" on storage.objects for delete to authenticated
  using (bucket_id = 'files' and has_perm(public.storage_org(name), 'edit'));

create table public.deck_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  name text not null check (length(name) between 1 and 120),
  file_path text not null check (file_path like '%.pptx' or file_path like '%.potx'),
  analysis jsonb not null default '{}',
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.deck_templates enable row level security;
create policy "see" on public.deck_templates for select using (is_member(org_id));
create policy "add" on public.deck_templates for insert with check (has_perm(org_id, 'edit') and created_by = auth.uid() and storage_org(file_path) = org_id);
create policy "change" on public.deck_templates for update using (has_perm(org_id, 'edit')) with check (has_perm(org_id, 'edit') and storage_org(file_path) = org_id);
create policy "remove" on public.deck_templates for delete using (created_by = auth.uid() or has_perm(org_id, 'templates'));
