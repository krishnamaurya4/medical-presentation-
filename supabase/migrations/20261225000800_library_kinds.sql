-- A connection is either an MCP server or a catalogue library reached with the organisation's own API key.
alter table public.library_connections add column kind text not null default 'mcp' check (kind in ('mcp', 'apikey'));
alter table public.library_connections add column provider text not null default '' check (provider ~ '^[a-z0-9_]{0,40}$');
create unique index library_connections_provider on public.library_connections (org_id, provider) where provider <> '';

drop function public.library_connections_for_run(uuid);
create function public.library_connections_for_run(p_project uuid)
returns table (name text, url text, header text, secret text, kind text, provider text)
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select org_id into o from projects where id = p_project;
  if o is null or not can_edit_project(p_project) or not has_perm(o, 'agents') then raise exception 'not allowed'; end if;
  return query select c.name, c.url, c.header_name, coalesce(ds.decrypted_secret, ''), c.kind, c.provider
    from library_connections c left join vault.decrypted_secrets ds on ds.id = c.secret_id
    where c.org_id = o and c.enabled order by c.created_at;
end $$;
revoke all on function public.library_connections_for_run(uuid) from public, anon;
grant execute on function public.library_connections_for_run(uuid) to authenticated;
