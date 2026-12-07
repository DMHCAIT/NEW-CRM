-- Multi-course invoices are opt-in. Existing invoices and enrollment snapshots
-- are not rewritten.
alter table public.invoices add column multi_course_snapshot jsonb;
alter table public.invoice_items add column line_position integer;

create function public.invoice_multi_course_ready()
returns boolean language sql stable set search_path=public as $$ select true $$;
revoke all on function public.invoice_multi_course_ready() from public,anon;
grant execute on function public.invoice_multi_course_ready() to authenticated;

-- Only the public wrappers below supply this server-generated value.
do $migration$
declare
  v_source text := pg_get_functiondef('public.operational_create_priced_invoice(jsonb)'::regprocedure);
  v_old text := 'v_description := v_course.name;';
  v_new text := 'v_description := v_course.name;
    if jsonb_typeof(p_input->''__multi_courses'') = ''array'' then
      select sum((value->>''price'')::numeric) into v_price
        from jsonb_array_elements(p_input->''__multi_courses'');
    end if;';
begin
  if position(v_old in v_source)=0 then raise exception 'Unexpected invoice pricing function'; end if;
  execute replace(v_source,v_old,v_new);
end $migration$;

create function public.invoice_course_snapshot(p_ids jsonb, p_company text, p_currency text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_id uuid;
  v_course public.courses;
  v_price numeric;
  v_result jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_ids) is distinct from 'array' or jsonb_array_length(p_ids) not between 2 and 20
    then raise exception 'Choose between 2 and 20 courses'; end if;
  if p_company not in ('DMHCA','IBMP') or p_currency not in ('INR','USD')
    or (p_company='IBMP' and p_currency<>'USD') then raise exception 'Invalid company or currency'; end if;
  if (select count(distinct value) from jsonb_array_elements_text(p_ids)) <> jsonb_array_length(p_ids)
    then raise exception 'A course cannot be selected more than once'; end if;
  for v_id in select value::uuid from jsonb_array_elements_text(p_ids) order by value::uuid loop
    select * into v_course from public.courses where id=v_id for share;
    if not found or not v_course.is_active then raise exception 'Choose active catalog courses'; end if;
    v_price := case when p_company='IBMP' then v_course.price_ibmp_usd
      when p_currency='USD' then v_course.price_usd else v_course.price_inr end;
    if v_price is null or v_price < 1 then raise exception 'Every selected course needs a configured price'; end if;
    v_result := v_result || jsonb_build_array(jsonb_build_object('id',v_course.id,'name',v_course.name,'price',v_price));
  end loop;
  if (select sum((value->>'price')::numeric) from jsonb_array_elements(v_result)) > 99999999
    then raise exception 'Combined course price is too large'; end if;
  return v_result;
end $$;
revoke all on function public.invoice_course_snapshot(jsonb,text,text) from public,anon,authenticated;

create function public.set_multi_course_items(p_invoice_id uuid, p_snapshot jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare
  v_invoice public.invoices;
  v_item jsonb;
  v_price numeric;
  v_total numeric;
  v_cumulative numeric := 0;
  v_previous numeric := 0;
  v_amount numeric;
  v_position integer := 0;
begin
  select * into v_invoice from public.invoices where id=p_invoice_id for update;
  if not found then raise exception 'Invoice unavailable'; end if;
  select sum((value->>'price')::numeric) into v_total from jsonb_array_elements(p_snapshot);
  if v_total is null or v_total <= 0 then raise exception 'Invalid course snapshot'; end if;
  update public.invoices set multi_course_snapshot=p_snapshot where id=p_invoice_id;
  delete from public.invoice_items where invoice_id=p_invoice_id;
  for v_item in select value from jsonb_array_elements(p_snapshot) loop
    v_position := v_position + 1;
    v_price := (v_item->>'price')::numeric;
    v_cumulative := v_cumulative + v_price;
    v_amount := round(v_invoice.subtotal*v_cumulative/v_total,2)-v_previous;
    v_previous := v_previous+v_amount;
    insert into public.invoice_items(invoice_id,description,quantity,unit_price,amount,line_position)
      values(p_invoice_id,v_item->>'name',1,v_amount,v_amount,v_position);
  end loop;
end $$;
revoke all on function public.set_multi_course_items(uuid,jsonb) from public,anon,authenticated;

alter function public.operational_review_invoice_tax(uuid) rename to operational_review_single_invoice_tax;
revoke all on function public.operational_review_single_invoice_tax(uuid) from public,anon,authenticated;
create function public.operational_review_invoice_tax(p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_snapshot jsonb;
begin
  perform public.operational_review_single_invoice_tax(p_id);
  select multi_course_snapshot into v_snapshot from public.invoices where id=p_id;
  if v_snapshot is not null then perform public.set_multi_course_items(p_id,v_snapshot); end if;
end $$;
revoke all on function public.operational_review_invoice_tax(uuid) from public,anon;
grant execute on function public.operational_review_invoice_tax(uuid) to authenticated;

alter function public.operational_create_invoice(jsonb) rename to operational_create_single_invoice;
revoke all on function public.operational_create_single_invoice(jsonb) from public,anon,authenticated;
create function public.operational_create_invoice(p_input jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare
  v_input jsonb := p_input - '__multi_courses';
  v_snapshot jsonb;
  v_id uuid;
begin
  if auth.uid() is null or not public.is_verified_session() or not public.has_permission('invoices.create')
    then raise exception 'Not authorized'; end if;
  if p_input ? 'course_ids' then
    v_snapshot := public.invoice_course_snapshot(p_input->'course_ids',p_input->>'company_code',coalesce(p_input->>'currency','INR'));
    v_input := v_input || jsonb_build_object('course_id',v_snapshot->0->>'id','__multi_courses',v_snapshot);
  end if;
  v_id := public.operational_create_single_invoice(v_input);
  if v_snapshot is not null then perform public.set_multi_course_items(v_id,v_snapshot); end if;
  return v_id;
end $$;
revoke all on function public.operational_create_invoice(jsonb) from public,anon;
grant execute on function public.operational_create_invoice(jsonb) to authenticated;

alter function public.operational_create_installment_plan(jsonb) rename to operational_create_single_installment_plan;
revoke all on function public.operational_create_single_installment_plan(jsonb) from public,anon,authenticated;
create function public.operational_create_installment_plan(p_input jsonb)
returns uuid[] language plpgsql security definer set search_path=public as $$
declare
  v_input jsonb := p_input - '__multi_courses';
  v_snapshot jsonb;
  v_parent public.invoices;
  v_course_id uuid;
  v_ids uuid[];
  v_id uuid;
  v_lead uuid := (p_input->>'lead_id')::uuid;
  v_company text := p_input->>'company_code';
  v_currency text := coalesce(p_input->>'currency','INR');
  v_request uuid := (p_input->>'request_id')::uuid;
begin
  if auth.uid() is null or not public.is_verified_session() or not public.has_permission('invoices.create')
    then raise exception 'Not authorized'; end if;
  if v_request is not null then
    perform pg_advisory_xact_lock(hashtext(auth.uid()::text||v_request::text));
    select array_agg(id order by installment_number) into v_ids from public.invoices
      where created_by=auth.uid() and plan_request_id=v_request;
    if v_ids is not null then return v_ids; end if;
  end if;
  if nullif(p_input->>'parent_invoice_id','') is not null then
    select * into v_parent from public.invoices where id=(p_input->>'parent_invoice_id')::uuid and lead_id=v_lead;
    if not found then raise exception 'Enrollment unavailable'; end if;
  end if;
  if v_parent.multi_course_snapshot is not null then
    v_snapshot := v_parent.multi_course_snapshot;
    if jsonb_typeof(p_input->'course_ids') is distinct from 'array'
      or (select array_agg(value order by value) from jsonb_array_elements_text(p_input->'course_ids'))
        is distinct from (select array_agg(value->>'id' order by value->>'id') from jsonb_array_elements(v_snapshot))
      then raise exception 'Installments must retain the original courses'; end if;
  elsif p_input ? 'course_ids' then
    if v_parent.id is not null then raise exception 'Existing enrollment must retain its original course'; end if;
    v_snapshot := public.invoice_course_snapshot(p_input->'course_ids',v_company,v_currency);
  end if;

  if v_snapshot is not null then
    for v_course_id in select (value->>'id')::uuid from jsonb_array_elements(v_snapshot) order by 1 loop
      perform pg_advisory_xact_lock(hashtext(v_lead::text||v_course_id::text||coalesce(v_company,'')||v_currency));
    end loop;
    if v_parent.id is null and exists (
      select 1 from public.invoices i where i.lead_id=v_lead and i.company_code=v_company and i.currency=v_currency
        and i.payment_type='installments' and i.parent_invoice_id is null and i.status<>'rejected'
        and not (i.status='cancelled' and (i.discount_percent>0 or i.pricing_review_note is not null) and i.approved_at is null)
        and (i.course_id in (select (value->>'id')::uuid from jsonb_array_elements(v_snapshot))
          or exists(select 1 from jsonb_array_elements(coalesce(i.multi_course_snapshot,'[]'::jsonb)) old_course
            join jsonb_array_elements(v_snapshot) new_course on old_course->>'id'=new_course->>'id'))
    ) then raise exception 'A selected course already belongs to an installment enrollment. Continue that enrollment separately'; end if;
    v_input := v_input || jsonb_build_object('course_id',v_snapshot->0->>'id','__multi_courses',v_snapshot);
  elsif nullif(p_input->>'course_id','') is not null then
    v_course_id := (p_input->>'course_id')::uuid;
    perform pg_advisory_xact_lock(hashtext(v_lead::text||v_course_id::text||coalesce(v_company,'')||v_currency));
    if exists (
      select 1 from public.invoices i where i.lead_id=v_lead and i.company_code=v_company and i.currency=v_currency
        and i.payment_type='installments' and i.parent_invoice_id is null and i.status<>'rejected'
        and not (i.status='cancelled' and (i.discount_percent>0 or i.pricing_review_note is not null) and i.approved_at is null)
        and exists(select 1 from jsonb_array_elements(coalesce(i.multi_course_snapshot,'[]'::jsonb)) course
          where course->>'id'=v_course_id::text)
    ) then raise exception 'This course belongs to a combined installment enrollment. Continue that enrollment instead'; end if;
  end if;

  v_ids := public.operational_create_single_installment_plan(v_input);
  if v_snapshot is not null then
    foreach v_id in array v_ids loop perform public.set_multi_course_items(v_id,v_snapshot); end loop;
  end if;
  return v_ids;
end $$;
revoke all on function public.operational_create_installment_plan(jsonb) from public,anon;
grant execute on function public.operational_create_installment_plan(jsonb) to authenticated;
