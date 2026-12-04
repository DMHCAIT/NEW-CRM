begin;

create or replace function public.crm_pipeline_analytics(
  p_start date, p_end date, p_manager uuid default null, p_team uuid default null,
  p_counselor uuid default null, p_search text default '', p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  actor public.profiles;
  all_access boolean;
  scope_ids uuid[];
  result jsonb;
begin
  if not public.is_verified_session() or not public.has_permission('pipeline.view')
    or not public.has_permission('leads.view') then
    raise exception 'Pipeline and lead access required';
  end if;
  select * into actor from public.profiles where id = auth.uid() and status = 'active' and deleted_at is null;
  if not found or actor.role not in ('counselor', 'team_lead', 'manager', 'admin', 'super_admin')
    or (p_start is null) <> (p_end is null) or p_start > p_end
    or p_offset is null or p_offset < 0 or p_offset > 2147483600
    or length(coalesce(p_search, '')) > 200 then
    raise exception 'Invalid pipeline request';
  end if;
  all_access := actor.role = 'super_admin'
    or (actor.role = 'admin' and public.has_permission('users.view'));
  scope_ids := case when actor.role = 'counselor' then array[actor.id]
    else public.crm_scope_ids() end;

  with recursive
  visible as materialized (
    select id, full_name, role, reporting_to, deleted_at from public.profiles
    where all_access or id = any(scope_ids)
  ),
  named_groups as materialized (
    select id, first_value(id) over (partition by role, lower(trim(full_name)) order by id) as group_id
    from visible where deleted_at is null and role in ('manager', 'team_lead', 'counselor')
  ),
  ancestors as (
    select id as owner_id, id, role, reporting_to, 0 as depth, array[id] as visited from visible
    union all
    select a.owner_id, p.id, p.role, p.reporting_to, a.depth + 1, a.visited || p.id
    from ancestors a join visible p on p.id = a.reporting_to
    where not p.id = any(a.visited)
  ),
  nodes as materialized (
    select v.*, self.group_id,
      (select g.group_id from ancestors a join named_groups g on g.id = a.id
        where a.owner_id = v.id and a.role = 'manager' order by a.depth limit 1) as manager_id,
      (select g.group_id from ancestors a join named_groups g on g.id = a.id
        where a.owner_id = v.id and a.role = 'team_lead' order by a.depth limit 1) as team_id
    from visible v
    left join named_groups self on self.id = v.id
  ),
  eligible as materialized (
    select l.id, l.name, l.assignee_id,
      case when l.closure_fee::text in ('NaN', 'Infinity', '-Infinity') then null else l.closure_fee end as closure_fee,
      l.expected_closure_date,
      case when lower(trim(s.name)) = 'hot' then 'Hot' else 'Prospect' end as stage,
      case when n.deleted_at is not null then 'Deleted user' else n.full_name end as owner_name,
      case when n.deleted_at is null then n.role end as owner_role,
      n.group_id as owner_group_id, n.manager_id, n.team_id
    from public.leads l
    join public.lead_stages s on s.id = l.stage_id
    left join nodes n on n.id = l.assignee_id
    where not l.is_archived and l.merged_into_id is null
      and (p_start is null or l.expected_closure_date between p_start and p_end)
      and lower(trim(s.name)) in ('hot', 'prospect')
      and (p_start is null or (l.closure_fee is not null and l.closure_fee::text not in ('NaN', 'Infinity', '-Infinity')))
      and (all_access or l.assignee_id = any(scope_ids))
      and (p_manager is null or n.manager_id = p_manager)
      and (p_team is null or n.team_id = p_team)
      and (p_counselor is null or (n.role = 'counselor' and n.group_id = p_counselor))
      and (coalesce(trim(p_search), '') = '' or strpos(lower(l.name || ' ' || l.id::text || ' ' || coalesce(n.full_name, '')), lower(trim(p_search))) > 0)
  ),
  totals as (
    select count(*) as total, coalesce(sum(closure_fee), 0) as fee,
      count(*) filter (where closure_fee is null) as invalid_fee_count,
      count(*) filter (where stage = 'Hot') as hot_count,
      coalesce(sum(closure_fee) filter (where stage = 'Hot'), 0) as hot_fee,
      count(*) filter (where stage = 'Prospect') as prospect_count,
      coalesce(sum(closure_fee) filter (where stage = 'Prospect'), 0) as prospect_fee,
      count(*) filter (where owner_role is distinct from 'counselor') as other_count,
      coalesce(sum(closure_fee) filter (where owner_role is distinct from 'counselor'), 0) as other_fee,
      count(*) filter (where owner_role = 'counselor' and team_id is null) as no_team_count,
      coalesce(sum(closure_fee) filter (where owner_role = 'counselor' and team_id is null), 0) as no_team_fee,
      count(*) filter (where owner_role = 'counselor' and manager_id is null) as no_manager_count,
      coalesce(sum(closure_fee) filter (where owner_role = 'counselor' and manager_id is null), 0) as no_manager_fee
    from eligible
  ),
  groups as (
    select kind, group_id, count(*) as total, sum(closure_fee) as fee,
      count(*) filter (where stage = 'Hot') as hot_count,
      count(*) filter (where stage = 'Prospect') as prospect_count
    from eligible e
    cross join lateral (values ('manager', e.manager_id), ('team', e.team_id), ('counselor', e.owner_group_id)) g(kind, group_id)
    where e.owner_role = 'counselor' and group_id is not null
    group by kind, group_id
  ),
  options as (
    select coalesce(jsonb_agg(jsonb_build_object('id', n.group_id, 'name', trim(representative.full_name), 'role', n.role,
      'managerId', n.manager_id, 'teamId', n.team_id) order by representative.full_name, n.group_id), '[]'::jsonb) as value
    from nodes n join nodes representative on representative.id = n.group_id
    where n.deleted_at is null and n.role in ('manager', 'team_lead', 'counselor')
  ),
  breakdown as (
    select coalesce(jsonb_agg(jsonb_build_object('kind', k.kind, 'id', n.id,
      'name', trim(n.full_name), 'total', coalesce(g.total, 0), 'fee', coalesce(g.fee, 0), 'hotCount', coalesce(g.hot_count, 0),
      'prospectCount', coalesce(g.prospect_count, 0), 'managerId', n.manager_id, 'teamId', n.team_id)
      order by n.full_name, n.id), '[]'::jsonb) as value
    from nodes n
    cross join lateral (select case n.role when 'manager' then 'manager' when 'team_lead' then 'team'
      when 'counselor' then 'counselor' end as kind) k
    left join groups g on g.kind = k.kind and g.group_id = n.id
    where k.kind is not null and n.id = n.group_id and exists (
      select 1 from nodes member
      where member.deleted_at is null
        and (case k.kind when 'manager' then member.manager_id when 'team' then member.team_id else member.group_id end) = n.id
        and (p_manager is null or member.manager_id = p_manager)
        and (p_team is null or member.team_id = p_team)
        and (p_counselor is null or (member.role = 'counselor' and member.group_id = p_counselor))
    )
  ),
  page as (
    select e.*, team.full_name as team_name from eligible e
    left join nodes team on team.id = e.team_id
    order by e.expected_closure_date, e.id limit 50 offset p_offset
  )
  select jsonb_build_object(
    'summary', jsonb_build_object('total', t.total, 'fee', t.fee, 'hotCount', t.hot_count,
      'hotFee', t.hot_fee, 'prospectCount', t.prospect_count, 'prospectFee', t.prospect_fee,
      'otherCount', t.other_count, 'otherFee', t.other_fee, 'noTeamCount', t.no_team_count, 'noTeamFee', t.no_team_fee,
      'noManagerCount', t.no_manager_count, 'noManagerFee', t.no_manager_fee, 'invalidFeeCount', t.invalid_fee_count),
    'options', o.value, 'breakdown', b.value,
    'leads', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
      'stage', p.stage, 'fee', p.closure_fee, 'date', p.expected_closure_date,
      'owner', p.owner_name, 'team', p.team_name) order by p.expected_closure_date, p.id) from page p), '[]'::jsonb),
    'hasMore', t.total > p_offset::bigint + 50 and p_offset < 2147483600
  ) into result from totals t cross join options o cross join breakdown b;
  return result;
end;
$$;

revoke all on function public.crm_pipeline_analytics(date,date,uuid,uuid,uuid,text,integer) from public, anon;
grant execute on function public.crm_pipeline_analytics(date,date,uuid,uuid,uuid,text,integer) to authenticated;

commit;
