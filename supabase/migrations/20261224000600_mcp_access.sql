-- Personal access keys for the LuminaMed MCP server, and the read-only tools it serves.
-- A key acts as the person who made it: they see only what their role and team already allow.
-- Only a SHA-256 hash of each key is stored; the key itself is shown once.

create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  org_id uuid not null references public.orgs on delete cascade,
  name text not null check (length(name) between 1 and 60),
  token_hash text not null unique,
  prefix text not null,
  last_used_at timestamptz,
  expires_at timestamptz not null default now() + interval '180 days',
  created_at timestamptz default now()
);
alter table public.api_tokens enable row level security;
create policy "own keys" on public.api_tokens for select using (user_id = auth.uid());
create policy "revoke own keys" on public.api_tokens for delete using (user_id = auth.uid());

create or replace function public.create_api_token(p_name text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare o uuid; t text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select org_id into o from members where user_id = auth.uid() limit 1;
  if o is null then raise exception 'No organisation'; end if;
  if (select count(*) from api_tokens where user_id = auth.uid()) >= 10 then raise exception 'You already have 10 keys. Remove one first.'; end if;
  t := 'lm_' || encode(gen_random_bytes(24), 'hex');
  insert into api_tokens (user_id, org_id, name, token_hash, prefix)
  values (auth.uid(), o, left(trim(p_name), 60), encode(digest(t, 'sha256'), 'hex'), left(t, 9));
  perform log_audit(o, 'mcp.key.created', left(trim(p_name), 60), '{}');
  return t;
end $$;

-- Every MCP tool call comes through here. It finds the key's owner, then answers only from rows that person can see.
create or replace function public.mcp_call(p_hash text, p_tool text, p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare u uuid; o uuid; pid uuid; q text; res jsonb; d record;
begin
  select user_id, org_id into u, o from api_tokens where token_hash = p_hash and expires_at > now();
  if u is null then raise exception 'invalid key'; end if;
  if not exists (select 1 from members where user_id = u and org_id = o) then raise exception 'invalid key'; end if;
  update api_tokens set last_used_at = now() where token_hash = p_hash and (last_used_at is null or last_used_at < now() - interval '5 minutes');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  q := nullif(trim(coalesce(p_args->>'query', '')), '');
  if p_args ? 'project_id' then
    begin pid := (p_args->>'project_id')::uuid; exception when others then raise exception 'project_id is not valid'; end;
    if not exists (select 1 from projects p where p.id = pid and p.org_id = o and can_see_project_row(p.org_id, p.owner_id, p.team)) then
      raise exception 'Project not found, or you do not have access to it';
    end if;
  end if;

  if p_tool <> 'list_projects' and pid is null then raise exception 'project_id is required; call list_projects first'; end if;

  if p_tool = 'list_projects' then
    select coalesce(jsonb_agg(x order by x->>'updated_at' desc), '[]') into res from (
      select jsonb_build_object('project_id', p.id, 'name', p.name, 'industry', p.industry, 'study', p.study, 'team', p.team,
                                'status', p.status, 'objective', p.brief->>'objective', 'updated_at', p.updated_at) x
      from projects p where p.org_id = o and can_see_project_row(p.org_id, p.owner_id, p.team)
        and (q is null or p.name ilike '%' || q || '%' or p.study ilike '%' || q || '%' or coalesce(p.brief->>'objective', '') ilike '%' || q || '%')
      limit 50) s;
  elsif p_tool = 'get_brief' then
    select jsonb_build_object('name', p.name, 'confidential', p.confidential, 'status', p.status, 'brief', p.brief - 'plan',
                              'search_plan', p.brief->'plan') into res from projects p where p.id = pid;
  elsif p_tool = 'search_evidence' then
    select jsonb_build_object(
      'sources', coalesce((select jsonb_agg(jsonb_build_object('key', r.key, 'title', r.data->>'title', 'journal', r.data->>'journal',
                    'year', r.data->>'year', 'doi', r.data->>'doi', 'pmid', r.data->>'pmid', 'nct', r.data->>'nct_id',
                    'screen', r.screen, 'abstract', left(coalesce(r.data->>'abstract', ''), 1500)))
                  from (select * from records r where r.project_id = pid and r.screen <> 'exclude'
                          and (q is null or r.data->>'title' ilike '%' || q || '%' or coalesce(r.data->>'abstract', '') ilike '%' || q || '%')
                        order by (r.screen = 'include') desc limit 40) r), '[]'),
      'findings', coalesce((select jsonb_agg(jsonb_build_object('source_key', r.key, 'claim', e.claim, 'passage', e.passage,
                    'numbers', e.numbers, 'review', e.review))
                  from evidence e join records r on r.id = e.record_id
                  where e.project_id = pid and e.review <> 'Rejected'
                    and (q is null or e.claim ilike '%' || q || '%' or e.passage ilike '%' || q || '%') limit 60), '[]')) into res;
  elsif p_tool = 'get_deck' then
    select id, spec, version, cite_style, updated_at into d from decks where project_id = pid order by updated_at desc limit 1;
    if d.id is null then
      res := jsonb_build_object('deck', null, 'note', 'This project has no deck yet.');
    else
      res := jsonb_build_object('version', d.version, 'updated_at', d.updated_at, 'cite_style', d.cite_style,
        'title', d.spec->>'title',
        'slides', coalesce((select jsonb_agg(jsonb_build_object('number', n, 'layout', s->>'layout', 'kicker', s->>'kicker', 'title', s->>'title',
                    'hidden', coalesce((s->>'skip')::boolean, false), 'blocks', s->'blocks', 'notes', s->>'notes') order by n)
                  from jsonb_array_elements(d.spec->'slides') with ordinality as t(s, n)), '[]'),
        'approvals', coalesce((select jsonb_agg(jsonb_build_object('version', a.version, 'step', a.step, 'decision', a.decision,
                    'code', a.approval_code, 'at', a.at) order by a.at desc) from approvals a where a.deck_id = d.id), '[]'),
        'open_comments', (select count(*) from comments c where c.deck_id = d.id and not c.resolved),
        'note', 'Citations appear as [[key]]; the key matches search_evidence sources. Draft until MLR approves the current version.');
    end if;
  elsif p_tool = 'get_search_log' then
    select coalesce(jsonb_agg(jsonb_build_object('library', s.library, 'query', s.query, 'total', s.total, 'retrieved', s.retrieved, 'ran_at', s.ran_at)
             order by s.ran_at desc), '[]') into res from (select * from searches where project_id = pid order by ran_at desc limit 50) s;
  else
    raise exception 'Unknown tool';
  end if;
  return res;
end $$;

revoke all on function public.create_api_token(text) from public, anon;
grant execute on function public.create_api_token(text) to authenticated;
-- The MCP route calls mcp_call without a user session; the key hash is the credential.
revoke all on function public.mcp_call(text, text, jsonb) from public;
grant execute on function public.mcp_call(text, text, jsonb) to anon, authenticated;
