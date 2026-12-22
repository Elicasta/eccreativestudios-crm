create or replace function studio_document_private.invoice_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare w public.studio_invoice_workflows%rowtype; slug text;
begin
 select * into w from public.studio_invoice_workflows where invoice_id=old.id;
 if not found then
  if old.status='draft' and new.status in ('open','partially_paid','paid','past_due') then
   select o.slug into slug from public.organizations o where o.id=old.organization_id;
   if slug in ('ec-creative-studios','the-story-room') then raise exception 'Enroll invoice in studio approval workflow first';end if;
  end if;
  return new;
 end if;
 if new.organization_id<>old.organization_id or new.contact_id<>old.contact_id or new.number<>old.number or new.currency<>old.currency
 or new.total<>old.total or new.subtotal<>old.subtotal or new.tax_total<>old.tax_total or new.discount_total<>old.discount_total
 or new.proposal_id is distinct from old.proposal_id or new.contract_id is distinct from old.contract_id or new.deleted_at is distinct from old.deleted_at
 or new.kind<>old.kind then raise exception 'Managed invoice snapshot is immutable'; end if;
 if new.status in ('open','partially_paid','paid','past_due') and w.state<>'open' then raise exception 'Studio approval and transfer verification required'; end if;
 return new;
end;$$;
create function studio_document_private.invoice_insert_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status<>'draft' and exists(select 1 from public.organizations o where o.id=new.organization_id and o.slug in ('ec-creative-studios','the-story-room')) then raise exception 'New studio invoices must start as drafts';end if;
 return new;
end;$$;
revoke all on function studio_document_private.invoice_insert_guard() from public,anon,authenticated;
create trigger studio_invoice_start_as_draft before insert on public.invoices for each row execute function studio_document_private.invoice_insert_guard();
