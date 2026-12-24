-- Signing up: the first user creates their organisation and becomes its Head / Admin.
create or replace function public.create_org(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o uuid; admin_role uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Give the organisation a name'; end if;
  insert into orgs (name) values (trim(p_name)) returning id into o;
  perform seed_roles(o);
  select id into admin_role from roles where org_id = o and key = 'admin';
  insert into members (org_id, user_id, role_id) values (o, auth.uid(), admin_role);
  insert into model_settings (org_id) values (o);
  insert into audit_log (org_id, actor, action, target) values (o, auth.uid(), 'org.created', p_name);
  return o;
end $$;
revoke all on function public.create_org(text) from public;
grant execute on function public.create_org(text) to authenticated;

alter table public.projects alter column owner_id set default auth.uid();

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger projects_touch before update on public.projects for each row execute function touch_updated_at();
create trigger decks_touch before update on public.decks for each row execute function touch_updated_at();
