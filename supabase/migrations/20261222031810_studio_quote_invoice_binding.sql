-- Staging QA only. Do not apply to production until live routing is separately approved.
create table public.studio_invoice_quote_bindings (
 invoice_id uuid primary key references public.invoices(id) on delete restrict,
 organization_id uuid not null references public.organizations(id),
 proposal_id uuid not null references public.proposals(id),
 proposal_version integer not null,
 deposit_cents bigint not null check(deposit_cents>=0),
 due_days integer not null check(due_days between 1 and 90),
 created_at timestamptz not null default now(),
 unique(proposal_id,proposal_version)
);
alter table public.studio_invoice_quote_bindings enable row level security;
revoke all on public.studio_invoice_quote_bindings from public,anon,authenticated;
grant select on public.studio_invoice_quote_bindings to authenticated;
create policy studio_binding_read on public.studio_invoice_quote_bindings for select to authenticated using(public.has_org_role(organization_id,array['owner','admin']::public.app_role[]));

create function studio_document_private.snapshot_invoice_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; b public.studio_invoice_quote_bindings%rowtype; p public.proposals%rowtype; expected jsonb; actual jsonb;
begin
 select * into i from public.invoices where id=new.invoice_id;
 if i.proposal_id is not null then
  select * into b from public.studio_invoice_quote_bindings where invoice_id=i.id and organization_id=i.organization_id and proposal_id=i.proposal_id;
  if not found then raise exception 'Create invoice from accepted quote before enrolling'; end if;
  select * into p from public.proposals where id=b.proposal_id and organization_id=i.organization_id and contact_id=i.contact_id and status='accepted' and version=b.proposal_version and deleted_at is null;
  if not found or (i.subtotal,i.discount_total,i.tax_total,i.total,i.currency) is distinct from (p.subtotal,p.discount_total,p.tax_total,p.total,p.currency) then raise exception 'Accepted quote amounts differ from invoice'; end if;
  select jsonb_agg(jsonb_build_array(name,description,quantity,unit_price,position) order by position,name,description,quantity,unit_price) into expected from public.proposal_items where proposal_id=p.id and organization_id=i.organization_id and (not is_optional or is_selected);
  select jsonb_agg(jsonb_build_array(name,description,quantity,unit_price,position) order by position,name,description,quantity,unit_price) into actual from public.invoice_items where invoice_id=i.id and organization_id=i.organization_id;
  if expected is null or expected is distinct from actual or b.deposit_cents>(i.total*100)::bigint then raise exception 'Accepted quote lines differ from invoice'; end if;
 end if;
 new.snapshot:=new.snapshot||jsonb_build_object('depositCents',coalesce(b.deposit_cents,0),'remainingCents',(i.total*100)::bigint-coalesce(b.deposit_cents,0),'quoteVersion',b.proposal_version);
 return new;
end;$$;
revoke all on function studio_document_private.snapshot_invoice_guard() from public,anon,authenticated;
create trigger studio_snapshot_invoice_guard before insert on public.studio_invoice_workflows for each row execute function studio_document_private.snapshot_invoice_guard();

create function studio_document_private.create_snapshot_invoice(target_contract_id uuid,deposit_cents bigint,due_days integer,request_id uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare c public.contracts%rowtype; p public.proposals%rowtype; existing public.studio_invoice_quote_bindings%rowtype; created uuid; line_total numeric; doc_number text;
begin
 if auth.uid() is null or request_id is null or deposit_cents is null or due_days is null or due_days not between 1 and 90 then raise exception 'Invalid invoice request'; end if;
 select * into c from public.contracts where id=target_contract_id and deleted_at is null for update;
 if not found or c.status<>'accepted' or not public.has_org_role(c.organization_id,array['owner','admin']::public.app_role[]) then raise exception 'Signed contract and owner/admin access required'; end if;
 select * into p from public.proposals where id=c.proposal_id and organization_id=c.organization_id and contact_id=c.contact_id and deleted_at is null for update;
 if not found or p.status<>'accepted' or p.currency<>'USD' or p.total<=0 or deposit_cents<0 or deposit_cents>(p.total*100)::bigint then raise exception 'Invalid accepted quote or deposit'; end if;
 select * into existing from public.studio_invoice_quote_bindings where proposal_id=p.id and proposal_version=p.version;
 if found then
  if existing.deposit_cents<>deposit_cents or existing.due_days<>due_days then raise exception 'Invoice already exists with different terms'; end if;
  return existing.invoice_id;
 end if;
 if exists(select 1 from public.invoices where proposal_id=p.id and organization_id=c.organization_id and deleted_at is null) then raise exception 'An invoice already exists for this quote; review it before creating another'; end if;
 select sum(round(quantity*unit_price,2)) into line_total from public.proposal_items where proposal_id=p.id and organization_id=c.organization_id and (not is_optional or is_selected);
 if line_total is null or line_total<>p.subtotal or p.subtotal-p.discount_total+p.tax_total<>p.total or exists(select 1 from public.proposal_items where proposal_id=p.id and (not is_optional or is_selected) and (quantity<=0 or unit_price<0)) then raise exception 'Accepted quote totals do not match its lines'; end if;
 doc_number:=public.next_document_number(c.organization_id,'invoice');
 insert into public.invoices(organization_id,contact_id,proposal_id,contract_id,number,kind,currency,subtotal,discount_total,tax_total,total,due_at,created_by)
 values(c.organization_id,c.contact_id,p.id,c.id,doc_number,'full',p.currency,p.subtotal,p.discount_total,p.tax_total,p.total,now()+make_interval(days=>due_days),auth.uid()) returning id into created;
 insert into public.invoice_items(organization_id,invoice_id,name,description,quantity,unit_price,position)
 select c.organization_id,created,name,description,quantity,unit_price,position from public.proposal_items where proposal_id=p.id and organization_id=c.organization_id and (not is_optional or is_selected);
 insert into public.studio_invoice_quote_bindings(invoice_id,organization_id,proposal_id,proposal_version,deposit_cents,due_days) values(created,c.organization_id,p.id,p.version,deposit_cents,due_days);
 perform studio_document_private.studio_start_invoice_workflow(created,request_id);
 return created;
end;$$;
revoke all on function studio_document_private.create_snapshot_invoice(uuid,bigint,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function studio_document_private.create_snapshot_invoice(uuid,bigint,integer,uuid) to authenticated;
create function public.studio_create_snapshot_invoice(target_contract_id uuid,deposit_cents bigint,due_days integer,request_id uuid) returns uuid language sql security invoker set search_path='' as $$
 select studio_document_private.create_snapshot_invoice(target_contract_id,deposit_cents,due_days,request_id);
$$;
revoke all on function public.studio_create_snapshot_invoice(uuid,bigint,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.studio_create_snapshot_invoice(uuid,bigint,integer,uuid) to authenticated;

-- Defense in depth: legacy send cannot open a quote-linked staging invoice without the approved workflow.
create function studio_document_private.test_invoice_open_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.proposal_id is not null and new.status in ('open','partially_paid','paid','past_due') and exists(select 1 from public.organizations where id=new.organization_id and slug in ('ec-creative-studios','the-story-room')) and not exists(select 1 from public.studio_invoice_workflows where invoice_id=new.id and state='open') then raise exception 'Quote invoice requires approved workflow'; end if;
 return new;
end;$$;
revoke all on function studio_document_private.test_invoice_open_guard() from public,anon,authenticated;
create trigger studio_test_invoice_open_guard before insert or update on public.invoices for each row execute function studio_document_private.test_invoice_open_guard();

create or replace function studio_document_private.test_reference_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.external_reference is not null and new.external_reference !~ '^DEMO-[A-Z0-9-]{1,80}$' then raise exception 'Test mode requires DEMO- reference'; end if;
 return new;
end;$$;
revoke all on function studio_document_private.test_reference_guard() from public,anon,authenticated;
create trigger studio_test_transfer_reference before insert or update on public.studio_invoice_workflows for each row execute function studio_document_private.test_reference_guard();
create trigger studio_test_receipt_reference before insert on public.payments for each row when(new.method='pixieset_verified') execute function studio_document_private.test_reference_guard();
