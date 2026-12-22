-- Persistent business-specific invoice approval. Existing CRM invoices remain source of truth.
create schema if not exists studio_document_private;
revoke all on schema studio_document_private from public, anon;
grant usage on schema studio_document_private to authenticated;

create table public.studio_invoice_workflows (
 invoice_id uuid primary key references public.invoices(id) on delete restrict,
 organization_id uuid not null references public.organizations(id) on delete restrict,
 route text not null check (route in ('pixieset','native')),
 state text not null default 'review' check (state in ('review','approved','transfer_review','open')),
 snapshot jsonb not null,
 external_reference text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique (organization_id,invoice_id),
 check ((route='native' and state in ('review','open') and external_reference is null) or route='pixieset')
);
create unique index studio_pixieset_invoice_ref_unique on public.studio_invoice_workflows(organization_id,external_reference) where route='pixieset' and external_reference is not null;
create table public.studio_invoice_events (
 id bigint generated always as identity primary key,
 organization_id uuid not null,
 invoice_id uuid not null,
 command_id uuid not null,
 command text not null,
 actor_id uuid references auth.users(id),
 actor_role text not null,
 payload jsonb not null default '{}'::jsonb,
 resulting_state text not null,
 created_at timestamptz not null default now(),
 foreign key (organization_id,invoice_id) references public.studio_invoice_workflows(organization_id,invoice_id) on delete restrict,
 unique (invoice_id,command_id)
);
create index studio_invoice_events_org_idx on public.studio_invoice_events(organization_id,invoice_id,id);
alter table public.studio_invoice_workflows enable row level security;
alter table public.studio_invoice_events enable row level security;
revoke all on public.studio_invoice_workflows,public.studio_invoice_events from public,anon,authenticated;
grant select on public.studio_invoice_workflows,public.studio_invoice_events to authenticated;
create policy studio_workflow_read on public.studio_invoice_workflows for select to authenticated using(public.has_org_role(organization_id,array['owner','admin']::public.app_role[]));
create policy studio_event_read on public.studio_invoice_events for select to authenticated using(public.has_org_role(organization_id,array['owner','admin']::public.app_role[]));

-- Restrictive policies stop existing generic staff CRUD from mutating managed financial records.
create function studio_document_private.managed(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.studio_invoice_workflows w where w.invoice_id=target);
$$;
revoke all on function studio_document_private.managed(uuid) from public,anon,authenticated;
grant execute on function studio_document_private.managed(uuid) to authenticated;
create policy studio_managed_invoice_update on public.invoices as restrictive for update to authenticated using(not studio_document_private.managed(id)) with check(not studio_document_private.managed(id));
create policy studio_managed_invoice_delete on public.invoices as restrictive for delete to authenticated using(not studio_document_private.managed(id));
create policy studio_managed_items_insert on public.invoice_items as restrictive for insert to authenticated with check(not studio_document_private.managed(invoice_id));
create policy studio_managed_items_update on public.invoice_items as restrictive for update to authenticated using(not studio_document_private.managed(invoice_id)) with check(not studio_document_private.managed(invoice_id));
create policy studio_managed_items_delete on public.invoice_items as restrictive for delete to authenticated using(not studio_document_private.managed(invoice_id));
create policy studio_managed_payments_insert on public.payments as restrictive for insert to authenticated with check(not studio_document_private.managed(invoice_id));
create policy studio_managed_payments_update on public.payments as restrictive for update to authenticated using(not studio_document_private.managed(invoice_id)) with check(not studio_document_private.managed(invoice_id));
create policy studio_managed_payments_delete on public.payments as restrictive for delete to authenticated using(not studio_document_private.managed(invoice_id));

-- Prevent legacy staff-send RPC from opening a managed draft before approval.
create function studio_document_private.invoice_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare w public.studio_invoice_workflows%rowtype;
begin
 select * into w from public.studio_invoice_workflows where invoice_id=old.id;
 if not found then return new; end if;
 if new.organization_id<>old.organization_id or new.contact_id<>old.contact_id or new.number<>old.number or new.currency<>old.currency
 or new.total<>old.total or new.subtotal<>old.subtotal or new.tax_total<>old.tax_total or new.discount_total<>old.discount_total
 or new.proposal_id is distinct from old.proposal_id or new.contract_id is distinct from old.contract_id or new.deleted_at is distinct from old.deleted_at
 or new.kind<>old.kind then raise exception 'Managed invoice snapshot is immutable'; end if;
 if new.status in ('open','partially_paid','paid','past_due') and w.state<>'open' then raise exception 'Studio approval and transfer verification required'; end if;
 return new;
end;$$;
revoke all on function studio_document_private.invoice_guard() from public,anon,authenticated;
create trigger studio_invoice_guard before update on public.invoices for each row execute function studio_document_private.invoice_guard();

-- Serialize changes to line items with invoice enrollment, even through legacy functions.
create function studio_document_private.item_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 if tg_op='UPDATE' and new.invoice_id<>old.invoice_id then raise exception 'Invoice items cannot be reassigned'; end if;
 target:=case when tg_op='DELETE' then old.invoice_id else new.invoice_id end;
 perform 1 from public.invoices where id=target for update;
 if exists(select 1 from public.studio_invoice_workflows where invoice_id=target) then raise exception 'Managed invoice line items are immutable'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end;$$;
revoke all on function studio_document_private.item_guard() from public,anon,authenticated;
create trigger studio_invoice_item_guard before insert or update or delete on public.invoice_items for each row execute function studio_document_private.item_guard();

create function studio_document_private.payment_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare w public.studio_invoice_workflows%rowtype; target uuid;
begin
 if tg_op='UPDATE' and new.invoice_id<>old.invoice_id then raise exception 'Payment cannot be reassigned'; end if;
 target:=case when tg_op='DELETE' then old.invoice_id else new.invoice_id end;
 perform 1 from public.invoices where id=target for update;
 select * into w from public.studio_invoice_workflows where invoice_id=target;
 if not found then if tg_op='DELETE' then return old; end if; return new; end if;
 if tg_op<>'INSERT' then raise exception 'Managed payment evidence is immutable'; end if;
 if w.state<>'open' or new.status<>'succeeded' or (w.route='pixieset' and new.method is distinct from 'pixieset_verified') or (w.route='native' and (new.method is distinct from 'card' or new.stripe_payment_intent_id is null)) then raise exception 'Verified provider payment required'; end if;
 return new;
end;$$;
revoke all on function studio_document_private.payment_guard() from public,anon,authenticated;
create trigger studio_invoice_payment_guard before insert or update or delete on public.payments for each row execute function studio_document_private.payment_guard();

create function public.studio_start_invoice_workflow(target_invoice_id uuid, request_id uuid) returns public.studio_invoice_workflows
language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; w public.studio_invoice_workflows%rowtype; slug text; actor_role text; lines jsonb; line_total numeric; provider text;
begin
 if auth.uid() is null or request_id is null then raise exception 'Authentication and request ID required'; end if;
 select * into i from public.invoices where id=target_invoice_id and deleted_at is null for update;
 if not found or not public.has_org_role(i.organization_id,array['owner','admin']::public.app_role[]) then raise exception 'Invoice not found or access denied'; end if;
 select * into w from public.studio_invoice_workflows where invoice_id=i.id;
 if found then return w; end if;
 select o.slug into slug from public.organizations o where o.id=i.organization_id and deleted_at is null;
 provider:=case slug when 'ec-creative-studios' then 'pixieset' when 'the-story-room' then 'native' else null end;
 if provider is null or i.status<>'draft' or i.amount_paid<>0 or i.total<=0 or i.currency<>'USD' or exists(select 1 from public.payments p where p.invoice_id=i.id) then raise exception 'Only unpaid USD drafts in supported workspaces may be enrolled'; end if;
 if provider='pixieset' and not exists(select 1 from public.contracts c where c.id=i.contract_id and c.organization_id=i.organization_id and c.contact_id=i.contact_id and c.status='accepted' and c.deleted_at is null) then raise exception 'Signed contract required'; end if;
 select jsonb_agg(jsonb_build_object('id',ii.id,'name',ii.name,'quantity',ii.quantity,'unitPriceCents',(ii.unit_price*100)::bigint,'amountCents',(round(ii.quantity*ii.unit_price,2)*100)::bigint) order by ii.position,ii.id),sum(round(ii.quantity*ii.unit_price,2))
 into lines,line_total from public.invoice_items ii where ii.invoice_id=i.id and ii.organization_id=i.organization_id;
 if lines is null or line_total<>i.subtotal or i.subtotal-i.discount_total+i.tax_total<>i.total or exists(select 1 from public.invoice_items ii where ii.invoice_id=i.id and ii.unit_price<0) then raise exception 'Invoice totals do not match line items'; end if;
 select role::text into actor_role from public.organization_members where organization_id=i.organization_id and user_id=auth.uid() and status='active';
 insert into public.studio_invoice_workflows(invoice_id,organization_id,route,snapshot,created_by)
 values(i.id,i.organization_id,provider,jsonb_build_object('documentNumber',i.number,'currency',trim(i.currency),'items',lines,'subtotalCents',(i.subtotal*100)::bigint,'discountCents',(i.discount_total*100)::bigint,'taxCents',(i.tax_total*100)::bigint,'totalCents',(i.total*100)::bigint,'kind',i.kind,'proposalId',i.proposal_id),auth.uid()) returning * into w;
 insert into public.studio_invoice_events(organization_id,invoice_id,command_id,command,actor_id,actor_role,resulting_state) values(i.organization_id,i.id,request_id,'enroll',auth.uid(),actor_role,w.state);
 return w;
end;$$;
revoke all on function public.studio_start_invoice_workflow(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.studio_start_invoice_workflow(uuid,uuid) to authenticated;

create function public.studio_invoice_command(target_invoice_id uuid,request_id uuid,action_name text,input jsonb default '{}'::jsonb) returns public.studio_invoice_workflows
language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; w public.studio_invoice_workflows%rowtype; previous public.studio_invoice_events%rowtype; role_name text; ref text;
begin
 if auth.uid() is null or request_id is null or input is null or jsonb_typeof(input)<>'object' or length(input::text)>1500 then raise exception 'Invalid command'; end if;
 select * into i from public.invoices where id=target_invoice_id and deleted_at is null for update;
 if not found or not public.has_org_role(i.organization_id,array['owner','admin']::public.app_role[]) then raise exception 'Invoice not found or access denied'; end if;
 select * into w from public.studio_invoice_workflows where invoice_id=i.id and organization_id=i.organization_id for update;
 if not found then raise exception 'Invoice not enrolled'; end if;
 select * into previous from public.studio_invoice_events where invoice_id=i.id and command_id=request_id;
 if found then
  if previous.command<>action_name or previous.payload<>input or previous.actor_id is distinct from auth.uid() then raise exception 'Conflicting idempotency key'; end if;
  return w;
 end if;
 select role::text into role_name from public.organization_members where organization_id=i.organization_id and user_id=auth.uid() and status='active';
 if action_name='approve' and w.state='review' and input='{}'::jsonb then
  w.state:=case when w.route='native' then 'open' else 'approved' end;
 elsif action_name='report_transfer' and w.route='pixieset' and w.state='approved' then
  ref:=trim(input->>'reference');
  if ref is null or length(ref) not between 1 and 160 or input<>jsonb_build_object('reference',ref) then raise exception 'External draft reference required'; end if;
  w.external_reference:=ref; w.state:='transfer_review';
 elsif action_name='verify_transfer' and w.route='pixieset' and w.state='transfer_review' then
  if input<>jsonb_build_object('reference',w.external_reference,'amountCents',(i.total*100)::bigint,'currency',trim(i.currency)) then raise exception 'External invoice does not match approved amounts'; end if;
  w.state:='open';
 else raise exception 'Invalid workflow transition'; end if;
 update public.studio_invoice_workflows set state=w.state,external_reference=w.external_reference,updated_at=now() where invoice_id=i.id returning * into w;
 if w.state='open' then update public.invoices set status='open',sent_at=coalesce(sent_at,now()) where id=i.id and status='draft'; end if;
 insert into public.studio_invoice_events(organization_id,invoice_id,command_id,command,actor_id,actor_role,payload,resulting_state) values(i.organization_id,i.id,request_id,action_name,auth.uid(),role_name,input,w.state);
 return w;
end;$$;
revoke all on function public.studio_invoice_command(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.studio_invoice_command(uuid,uuid,text,jsonb) to authenticated;

-- Service-only reconciliation. No browser or AI account is granted EXECUTE.
create unique index studio_pixieset_receipt_unique on public.payments(organization_id,external_reference) where method='pixieset_verified';
create function public.studio_record_pixieset_payment(org_id uuid,target_invoice_id uuid,external_invoice text,receipt_reference text,amount_cents bigint,currency_code text,received_at timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; w public.studio_invoice_workflows%rowtype; p public.payments%rowtype; payment_id uuid; paid numeric;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Verified service required'; end if;
 if receipt_reference is null or length(trim(receipt_reference)) not between 1 and 160 or amount_cents is null or amount_cents<=0 or received_at is null then raise exception 'Invalid receipt'; end if;
 select * into i from public.invoices where id=target_invoice_id and organization_id=org_id and deleted_at is null for update;
 if not found then raise exception 'Invoice not found'; end if;
 select * into w from public.studio_invoice_workflows where invoice_id=i.id and organization_id=org_id;
 if not found or w.route<>'pixieset' or w.state<>'open' or w.external_reference is distinct from external_invoice or trim(i.currency) is distinct from upper(currency_code) then raise exception 'Payment does not match verified Pixieset invoice'; end if;
 select * into p from public.payments where organization_id=org_id and method='pixieset_verified' and external_reference=trim(receipt_reference);
 if found then
  if p.invoice_id<>i.id or p.amount<>amount_cents::numeric/100 or p.currency<>i.currency then raise exception 'Conflicting receipt'; end if; return p.id;
 end if;
 if i.status not in ('open','partially_paid','past_due') or amount_cents::numeric/100>i.balance_due then raise exception 'Invalid payable balance'; end if;
 insert into public.payments(organization_id,invoice_id,contact_id,amount,currency,status,method,external_reference,received_at)
 values(org_id,i.id,i.contact_id,amount_cents::numeric/100,i.currency,'succeeded','pixieset_verified',trim(receipt_reference),received_at) returning id into payment_id;
 paid:=i.amount_paid+amount_cents::numeric/100;
 update public.invoices set amount_paid=paid,status=case when paid=total then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end,paid_at=case when paid=total then received_at else paid_at end where id=i.id;
 update public.contacts set lifetime_value=lifetime_value+amount_cents::numeric/100 where id=i.contact_id;
 insert into public.activity_logs(organization_id,contact_id,entity_type,entity_id,action,summary,metadata) values(org_id,i.contact_id,'payment',payment_id,'payment.succeeded','Verified Pixieset payment received',jsonb_build_object('amountCents',amount_cents,'currency',currency_code));
 return payment_id;
end;$$;
revoke all on function public.studio_record_pixieset_payment(uuid,uuid,text,text,bigint,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.studio_record_pixieset_payment(uuid,uuid,text,text,bigint,text,timestamptz) to service_role;

create policy studio_managed_invoice_visibility on public.invoices as restrictive for select to authenticated using(not studio_document_private.managed(id) or status<>'draft' or public.has_org_role(organization_id,array['owner','admin','manager','staff']::public.app_role[]));
