begin;

alter table public.notes
  add column edited_at timestamptz,
  add column edited_by uuid references public.profiles(id) on delete set null,
  add column edited_by_name text;

create or replace function public.edit_live_lead_note(p_lead_id uuid, p_note_id uuid, p_content text, p_original_content text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare current_content text;
begin
  if not public.is_verified_session() or not public.has_permission('leads.edit') then
    raise exception 'Lead edit permission required';
  end if;
  if not exists (select 1 from public.leads l where l.id = p_lead_id and not l.is_archived
    and (l.assignee_id = auth.uid() or public.user_in_scope(l.assignee_id) or public.has_permission('users.view')))
  then raise exception 'Lead not found within your accessible scope'; end if;
  if p_content is null or length(p_content) > 10000 or p_original_content is null then
    raise exception 'Invalid note content';
  end if;
  select n.content into current_content from public.notes n
    where n.id = p_note_id and n.lead_id = p_lead_id for update;
  if not found then return 'not_found'; end if;
  if current_content is distinct from p_original_content then return 'conflict'; end if;
  if p_content !~ '[^[:space:]]' and not exists (select 1 from public.note_images i where i.note_id = p_note_id) then
    return 'empty';
  end if;
  update public.notes set content = btrim(p_content), edited_at = clock_timestamp(),
    edited_by = auth.uid(), edited_by_name = (select full_name from public.profiles where id = auth.uid())
    where id = p_note_id and lead_id = p_lead_id and content is distinct from btrim(p_content);
  return 'updated';
end $$;

revoke all on function public.edit_live_lead_note(uuid,uuid,text,text) from public, anon;
grant execute on function public.edit_live_lead_note(uuid,uuid,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
