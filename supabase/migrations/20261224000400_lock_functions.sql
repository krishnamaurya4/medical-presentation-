-- Signed-out visitors can't call any of the app's functions, and every function has a fixed search path.
alter function public.deck_project(uuid) set search_path = public;
alter function public.seed_roles(uuid) set search_path = public;
alter function public.touch_updated_at() set search_path = public;

revoke execute on function public.is_member(uuid) from anon, public;
revoke execute on function public.has_perm(uuid, text) from anon, public;
revoke execute on function public.can_see_project(uuid) from anon, public;
revoke execute on function public.can_edit_project(uuid) from anon, public;
revoke execute on function public.create_org(text) from anon, public;
revoke execute on function public.seed_roles(uuid) from anon, authenticated, public;
revoke execute on function public.deck_project(uuid) from anon, public;
grant execute on function public.is_member(uuid), public.has_perm(uuid, text), public.can_see_project(uuid),
  public.can_edit_project(uuid), public.deck_project(uuid), public.create_org(text) to authenticated;
