create or replace function public.crm_lead_page(filter_json jsonb, timezone_name text default 'UTC',
  page_size integer default 50, after_created timestamptz default null, after_id uuid default null,
  count_only boolean default false, owner_filter text default '', stage_filter text default '', sort_key text default 'newest',
  page_offset integer default 0, sort_cursor jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  predicate text;
  refs text := 'with stage_refs as materialized (select id,name,is_active from public.lead_stages
      where is_active or (select public.has_permission(''settings.manage''))),
    profile_refs as materialized (select id,full_name from public.profiles
      where id=auth.uid() or public.user_in_scope(id) or (select public.has_permission(''users.view''))) ';
  joins text := ' from public.leads l left join stage_refs s on s.id=l.stage_id
    left join profile_refs a on a.id=l.assignee_id left join profile_refs m on m.id=l.modified_by ';
  ids jsonb; records jsonb; total bigint; ordering text; search text;
  owners text[]; owner_ids uuid[]; include_unassigned boolean;
begin
  if not public.is_verified_session() or not public.has_permission('leads.view') then
    raise exception 'Lead access required'; end if;
  if page_size not between 1 and 100 or page_offset not between 0 and 1000000 then raise exception 'Invalid page'; end if;
  if (after_created is null) <> (after_id is null) then raise exception 'Invalid cursor'; end if;
  search := lower(trim(coalesce(filter_json->>'query','')));
  if length(search)>500 then raise exception 'Invalid lead filter'; end if;
  predicate := public.crm_lead_predicate(filter_json,timezone_name) ||
    ' and ((select public.has_permission(''users.view'')) or l.assignee_id = any((select public.crm_scope_ids())::uuid[]))';
  if search <> '' then predicate := predicate || ' and (' || public.crm_lead_search_candidate(search) || ')'; end if;
  if owner_filter <> '' then
    owners := string_to_array(owner_filter, ',');
    if exists (select 1 from unnest(owners) owner where owner <> '__unassigned'
      and owner !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
      raise exception 'Invalid owner filter';
    end if;
    include_unassigned := '__unassigned' = any(owners);
    select coalesce(array_agg(owner::uuid), '{}'::uuid[]) into owner_ids
      from unnest(owners) owner where owner <> '__unassigned';
    predicate := predicate || format(' and (l.assignee_id = any(%L::uuid[])%s)',
      owner_ids, case when include_unassigned then ' or l.assignee_id is null' else '' end);
  end if;
  if stage_filter = '__none' then predicate := predicate || ' and (l.stage_id is null or not coalesce(s.is_active,false))';
  elsif stage_filter <> '' then predicate := predicate || format(' and l.stage_id = %L::uuid',stage_filter); end if;
  if count_only then
    execute refs || 'select count(*)' || joins || ' where ' || predicate into total;
    return jsonb_build_object('total',total,'ids','[]'::jsonb,'hasMore',false);
  end if;
  if after_created is not null then
    if sort_key = 'name' then
      if jsonb_typeof(sort_cursor->'name') is distinct from 'string' then raise exception 'Invalid name cursor'; end if;
      predicate := predicate || format(' and (l.name,l.id) > (%L,%L::uuid)',sort_cursor->>'name',after_id);
    elsif sort_key = 'followUp' then
      if jsonb_typeof(sort_cursor->'name') is distinct from 'string' or not sort_cursor ? 'followUpAt' then raise exception 'Invalid follow-up cursor'; end if;
      if sort_cursor->>'followUpAt' is null then
        predicate := predicate || format(' and l.next_followup_at is null and (l.name,l.id) > (%L,%L::uuid)',sort_cursor->>'name',after_id);
      else
        predicate := predicate || format(' and (l.next_followup_at > %L::timestamptz or l.next_followup_at is null
          or (l.next_followup_at = %L::timestamptz and (l.name,l.id) > (%L,%L::uuid)))',
          sort_cursor->>'followUpAt',sort_cursor->>'followUpAt',sort_cursor->>'name',after_id);
      end if;
    else
      predicate := predicate || format(' and (l.created_at,l.id) < (%L::timestamptz,%L::uuid)',after_created,after_id);
    end if;
  end if;
  ordering := case sort_key when 'newest' then 'l.created_at desc,l.id desc'
    when 'name' then 'l.name,l.id' when 'followUp' then 'l.next_followup_at nulls last,l.name,l.id' else null end;
  if ordering is null then raise exception 'Invalid sort'; end if;
  execute refs || format('select coalesce(jsonb_agg(jsonb_build_object(''id'',id,''createdAt'',created_at,''name'',name,''followUpAt'',next_followup_at)),''[]''::jsonb)
    from (select l.id,l.created_at,l.name,l.next_followup_at %s where %s order by %s limit %s offset %s) page',
    joins,predicate,ordering,page_size+1,page_offset) into records;
  select coalesce(jsonb_agg(value->'id'),'[]'::jsonb) into ids from jsonb_array_elements(records - page_size);
  return jsonb_build_object('ids',ids,'hasMore',jsonb_array_length(records)>page_size,
    'nextCursor',case when jsonb_array_length(records)>page_size then records->(page_size-1) else null end);
end;
$$;
