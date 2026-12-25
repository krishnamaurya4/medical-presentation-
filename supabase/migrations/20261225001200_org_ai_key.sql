-- The organisation's own OpenRouter key, kept in Vault like library keys. Only the server reads it, for members who may run agents.
create or replace function public.org_ai_key(p_org uuid) returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not has_perm(p_org, 'agents') then return null; end if;
  select ds.decrypted_secret into k from library_connections c join vault.decrypted_secrets ds on ds.id = c.secret_id
    where c.org_id = p_org and c.provider = 'openrouter' and c.enabled limit 1;
  return k;
end $$;
revoke all on function public.org_ai_key(uuid) from public, anon;
grant execute on function public.org_ai_key(uuid) to authenticated;
