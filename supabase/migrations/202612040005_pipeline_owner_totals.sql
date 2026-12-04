begin;

do $$
declare
  definition text;
  replacement record;
begin
  select pg_get_functiondef('public.crm_pipeline_analytics(date,date,uuid,uuid,uuid,text,integer)'::regprocedure)
    into definition;
  for replacement in select * from (values
    ('(n.role = ''counselor'' and n.group_id = p_counselor)', '(n.group_id = p_counselor)'),
    ('(member.role = ''counselor'' and member.group_id = p_counselor)', '(member.group_id = p_counselor)'),
    ('owner_role is distinct from ''counselor''', 'owner_group_id is null'),
    ('owner_role = ''counselor'' and team_id is null', 'owner_group_id is not null and team_id is null'),
    ('owner_role = ''counselor'' and manager_id is null', 'owner_group_id is not null and manager_id is null'),
    ('where e.owner_role = ''counselor'' and group_id is not null', 'where e.owner_group_id is not null and group_id is not null'),
    (
      'cross join lateral (select case n.role when ''manager'' then ''manager'' when ''team_lead'' then ''team''
      when ''counselor'' then ''counselor'' end as kind) k',
      'cross join lateral (
        select ''manager'' as kind where n.role = ''manager''
        union all select ''team'' where n.role = ''team_lead''
        union all select ''counselor'' where n.role in (''manager'', ''team_lead'', ''counselor'')
      ) k'
    )
  ) as patches(before_sql, after_sql)
  loop
    if strpos(definition, replacement.before_sql) = 0 then
      raise exception 'Unexpected analytics function definition; owner totals migration aborted';
    end if;
    definition := replace(definition, replacement.before_sql, replacement.after_sql);
  end loop;
  execute definition;
end;
$$;

commit;
