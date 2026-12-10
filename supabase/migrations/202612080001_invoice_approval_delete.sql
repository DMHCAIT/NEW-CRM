begin;

alter table public.invoice_approvals
  drop constraint invoice_approvals_invoice_id_fkey,
  add constraint invoice_approvals_invoice_id_fkey
    foreign key (invoice_id) references public.invoices(id) on delete cascade;

commit;
