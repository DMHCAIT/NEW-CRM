create table public.invoice_number_sequence (
  singleton boolean primary key default true check (singleton),
  last_number bigint not null check (last_number >= 59)
);

alter table public.invoice_number_sequence enable row level security;
revoke all on public.invoice_number_sequence from public, anon, authenticated;

insert into public.invoice_number_sequence(singleton, last_number)
select true, greatest(59, coalesce(max(substring(invoice_no from 13)::bigint), 0))
from public.invoices
where invoice_no ~ '^NDMHC/26-27/[0-9]+$';

create function public.assign_invoice_number()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_number bigint;
begin
  update public.invoice_number_sequence
    set last_number = last_number + 1
    where singleton = true
    returning last_number into strict v_number;

  new.invoice_no := 'NDMHC/26-27/' || v_number::text;
  return new;
end;
$$;

revoke all on function public.assign_invoice_number() from public, anon, authenticated;

create trigger invoices_assign_invoice_number
before insert on public.invoices
for each row execute function public.assign_invoice_number();
