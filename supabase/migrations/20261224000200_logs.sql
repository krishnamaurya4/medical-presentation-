-- Audit and cost logs are append-only and written through these functions,
-- so a member can add rows for their own organisation, as themselves, and can never edit or delete them.

create or replace function public.log_audit(p_org uuid, p_action text, p_target text default null, p_detail jsonb default '{}')
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_org) then raise exception 'not a member of this organisation'; end if;
  insert into audit_log (org_id, actor, action, target, detail)
  values (p_org, auth.uid(), left(p_action, 80), left(p_target, 200), coalesce(p_detail, '{}'));
end $$;

create or replace function public.log_model_calls(p_project uuid, p_calls jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select org_id into o from projects where id = p_project;
  if o is null or not can_see_project(p_project) then raise exception 'project not found'; end if;
  insert into model_calls (org_id, project_id, task, model, cost_usd, ok)
  select o, p_project, left(c->>'task', 40), left(c->>'model', 120), coalesce((c->>'cost_usd')::numeric, 0), coalesce((c->>'ok')::boolean, true)
  from jsonb_array_elements(coalesce(p_calls, '[]')) c
  limit 200;
end $$;

revoke all on function public.log_audit(uuid, text, text, jsonb) from public, anon;
revoke all on function public.log_model_calls(uuid, jsonb) from public, anon;
grant execute on function public.log_audit(uuid, text, text, jsonb) to authenticated;
grant execute on function public.log_model_calls(uuid, jsonb) to authenticated;
