-- The projects table's own policies read the row's columns directly.
-- Looking the row up by id fails for a row that is being inserted, which made
-- "create a project and return its id" fail for every user.

create or replace function public.can_see_project_row(o uuid, owner uuid, t text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.org_id = o and m.user_id = auth.uid()
                 and (has_perm(o, 'viewAll') or owner = auth.uid() or (coalesce(t, '') <> '' and t = m.team)))
$$;

drop policy if exists "see" on public.projects;
drop policy if exists "edit" on public.projects;
drop policy if exists "delete" on public.projects;
create policy "see" on public.projects for select using (can_see_project_row(org_id, owner_id, team));
create policy "edit" on public.projects for update using (can_see_project_row(org_id, owner_id, team) and has_perm(org_id, 'edit'))
  with check (has_perm(org_id, 'edit'));
create policy "delete" on public.projects for delete using (can_see_project_row(org_id, owner_id, team) and has_perm(org_id, 'create') and has_perm(org_id, 'edit'));

revoke all on function public.can_see_project_row(uuid, uuid, text) from public, anon;
grant execute on function public.can_see_project_row(uuid, uuid, text) to authenticated;
