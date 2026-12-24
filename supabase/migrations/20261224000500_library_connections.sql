-- Libraries an organisation connects through MCP (its own licensed sources, for example).
-- Keys live in Supabase Vault. Members can see which libraries exist; only the engine run gets the key,
-- through a function that checks the person may run agents on that project.

create table public.library_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  name text not null check (length(name) between 2 and 60),
  url text not null check (url like 'https://%' and length(url) < 500),
  header_name text not null default 'Authorization' check (header_name ~ '^[A-Za-z0-9-]{1,60}$'),
  secret_id uuid,
  has_secret boolean not null default false,
  enabled boolean not null default true,
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz default now()
);
alter table public.library_connections enable row level security;
create policy "read" on public.library_connections for select using (is_member(org_id));
create policy "add" on public.library_connections for insert with check (has_perm(org_id, 'integ'));
create policy "change" on public.library_connections for update using (has_perm(org_id, 'integ')) with check (has_perm(org_id, 'integ'));
create policy "remove" on public.library_connections for delete using (has_perm(org_id, 'integ'));
-- Only set_library_secret may write the Vault link, so nobody can point a row at another organisation's key.
create or replace function public.guard_library_secret() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('lm.secret_write', true), '') <> 'on' then
    if tg_op = 'INSERT' then new.secret_id := null; new.has_secret := false;
    else new.secret_id := old.secret_id; new.has_secret := old.has_secret; new.org_id := old.org_id; end if;
  end if;
  return new;
end $$;
create trigger library_connections_guard before insert or update on public.library_connections
  for each row execute function guard_library_secret();

create or replace function public.set_library_secret(p_conn uuid, p_secret text) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid; sid uuid;
begin
  select org_id, secret_id into o, sid from library_connections where id = p_conn;
  if o is null or not has_perm(o, 'integ') then raise exception 'not allowed'; end if;
  if coalesce(p_secret, '') = '' then return; end if;
  if sid is null then
    sid := vault.create_secret(p_secret, 'library_' || p_conn::text, 'LuminaMed library key');
    perform set_config('lm.secret_write', 'on', true);
    update library_connections set secret_id = sid, has_secret = true where id = p_conn;
    perform set_config('lm.secret_write', 'off', true);
  else
    perform vault.update_secret(sid, p_secret);
  end if;
end $$;

create or replace function public.library_connections_for_run(p_project uuid)
returns table (name text, url text, header text, secret text)
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select org_id into o from projects where id = p_project;
  if o is null or not can_edit_project(p_project) or not has_perm(o, 'agents') then raise exception 'not allowed'; end if;
  return query select c.name, c.url, c.header_name, coalesce(ds.decrypted_secret, '')
    from library_connections c left join vault.decrypted_secrets ds on ds.id = c.secret_id
    where c.org_id = o and c.enabled order by c.created_at;
end $$;

create or replace function public.library_connection_for_test(p_conn uuid)
returns table (name text, url text, header text, secret text)
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select org_id into o from library_connections where id = p_conn;
  if o is null or not has_perm(o, 'integ') then raise exception 'not allowed'; end if;
  return query select c.name, c.url, c.header_name, coalesce(ds.decrypted_secret, '')
    from library_connections c left join vault.decrypted_secrets ds on ds.id = c.secret_id where c.id = p_conn;
end $$;

create or replace function public.drop_library_secret() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.secret_id is not null then delete from vault.secrets where id = old.secret_id; end if;
  return old;
end $$;
create trigger library_connections_drop_secret after delete on public.library_connections
  for each row execute function drop_library_secret();

revoke all on function public.set_library_secret(uuid, text) from public, anon;
revoke all on function public.library_connections_for_run(uuid) from public, anon;
revoke all on function public.library_connection_for_test(uuid) from public, anon;
revoke all on function public.drop_library_secret() from public, anon, authenticated;
revoke all on function public.guard_library_secret() from public, anon, authenticated;
grant execute on function public.set_library_secret(uuid, text), public.library_connections_for_run(uuid),
  public.library_connection_for_test(uuid) to authenticated;
