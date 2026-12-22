-- Staging-only payment reservations, refund/dispute accounting, and quote edits.
-- Do not apply to production. Studio OS remains the invoice and payment ledger.

create or replace function studio_document_private.test_reference_guard()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.external_reference is not null and new.external_reference !~ '^DEMO-[A-Z0-9-]{1,80}$' then
  raise exception 'Test mode requires DEMO- reference';
 end if;
 return new;
end;$$;
revoke all on function studio_document_private.test_reference_guard() from public,anon,authenticated;

alter table public.studio_invoice_workflows
  add column if not exists pixieset_balance_cents bigint,
  add column if not exists pixieset_balance_verified_at timestamptz,
  add column if not exists pixieset_cancelled_at timestamptz;

alter table public.refunds
  add column if not exists ledger_applied boolean not null default false;

alter table public.payments
  add column if not exists dispute_amount_applied numeric(12,2) not null default 0;

create table if not exists public.studio_payment_reservations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  channel text not null check (channel in ('stripe','zelle','pixieset')),
  purpose text not null check (purpose in ('deposit','remaining','full')),
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'active' check (status in ('active','settled','expired','released')),
  idempotency_key text not null,
  stripe_session_id text unique,
  checkout_url text,
  expires_at timestamptz not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (organization_id, idempotency_key)
);
create unique index if not exists studio_payment_reservation_active_invoice
  on public.studio_payment_reservations(invoice_id)
  where status = 'active';

alter table public.studio_payment_reservations enable row level security;
revoke all on public.studio_payment_reservations from public, anon, authenticated;
grant select on public.studio_payment_reservations to authenticated;
create policy studio_payment_reservations_staff_read on public.studio_payment_reservations
  for select to authenticated using (public.has_org_role(organization_id, array['owner','admin']::public.app_role[]));
create policy studio_payment_reservations_portal_read on public.studio_payment_reservations
  for select to authenticated using (
    exists(select 1 from public.invoices i where i.id=invoice_id and public.is_portal_contact(i.organization_id, i.contact_id))
  );

create table if not exists public.studio_staging_flags (
  id boolean primary key default true check (id),
  simulations_enabled boolean not null default true
);
insert into public.studio_staging_flags(id, simulations_enabled) values (true, true)
on conflict (id) do nothing;
alter table public.studio_staging_flags enable row level security;
revoke all on public.studio_staging_flags from public, anon, authenticated;

create or replace function studio_document_private.payable_cents(
  target_invoice public.invoices, deposit_cents bigint, payment_purpose text
) returns bigint language plpgsql immutable set search_path='' as $$
declare remaining bigint; deposit bigint;
begin
 if payment_purpose not in ('deposit','remaining','full') then raise exception 'Unknown payment purpose'; end if;
 remaining := greatest((target_invoice.balance_due*100)::bigint, 0);
 if remaining <= 0 then raise exception 'Invoice is already paid'; end if;
 deposit := coalesce(deposit_cents, 0);
 if payment_purpose='deposit' then
  if target_invoice.amount_paid <> 0 or deposit <= 0 then raise exception 'Deposit is not available'; end if;
  return least(deposit, remaining);
 end if;
 if payment_purpose='full' and target_invoice.amount_paid=0 then return (target_invoice.total*100)::bigint; end if;
 return remaining;
end;$$;

create or replace function studio_document_private.pixieset_blocks_collection(target_invoice_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.studio_invoice_workflows w
  where w.invoice_id=target_invoice_id
    and w.route='pixieset'
    and w.external_reference is not null
    and w.state in ('transfer_review','open')
    and w.pixieset_cancelled_at is null
    and (w.pixieset_balance_verified_at is null or coalesce(w.pixieset_balance_cents, 1) > 0)
 );
$$;

create or replace function studio_document_private.active_reservation(target_invoice_id uuid)
returns public.studio_payment_reservations language sql stable security definer set search_path='' as $$
 select * from public.studio_payment_reservations
 where invoice_id=target_invoice_id and status='active'
 limit 1;
$$;

create or replace function studio_document_private.reserve_invoice_payment(
  target_invoice_id uuid, payment_channel text, payment_purpose text
) returns public.studio_payment_reservations
language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; w public.studio_invoice_workflows%rowtype; existing public.studio_payment_reservations%rowtype; created public.studio_payment_reservations%rowtype; amount bigint; deposit bigint; slug text;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if payment_channel not in ('stripe','zelle') or payment_purpose not in ('deposit','remaining','full') then raise exception 'Invalid payment reservation'; end if;
 select * into i from public.invoices where id=target_invoice_id and deleted_at is null for update;
 if not found then raise exception 'Invoice not found'; end if;
 if not (public.is_portal_contact(i.organization_id, i.contact_id) or public.has_org_role(i.organization_id, array['owner','admin']::public.app_role[])) then
  raise exception 'Invoice not found';
 end if;
 select * into existing from public.studio_payment_reservations where invoice_id=i.id and status='active' for update;
 if found then
  if existing.channel=payment_channel and existing.purpose=payment_purpose then return existing; end if;
  raise exception 'Another payment reservation is already active for this invoice';
 end if;
 if exists(select 1 from public.studio_zelle_reports where invoice_id=i.id and status='pending') then
  raise exception 'A Zelle payment is already awaiting verification';
 end if;
 if studio_document_private.pixieset_blocks_collection(i.id) then
  raise exception 'An active Pixieset invoice must have a verified zero balance or be cancelled before another collection channel can start';
 end if;
 select * into w from public.studio_invoice_workflows where invoice_id=i.id;
 if found and w.state<>'open' then raise exception 'Invoice is not open for payment'; end if;
 if i.status not in ('open','partially_paid','past_due') or i.balance_due<=0 then raise exception 'Invoice is not payable'; end if;
 select o.slug into slug from public.organizations o where o.id=i.organization_id;
 if payment_channel='zelle' then
  if not exists(select 1 from public.studio_payment_settings s where s.organization_id=i.organization_id and s.zelle_enabled and s.zelle_verified) then
   raise exception 'Zelle is not configured for this studio';
  end if;
 end if;
 select coalesce((w.snapshot->>'depositCents')::bigint,0) into deposit;
 amount := studio_document_private.payable_cents(i, deposit, payment_purpose);
 insert into public.studio_payment_reservations(organization_id, invoice_id, channel, purpose, amount_cents, idempotency_key, expires_at, created_by)
 values (
  i.organization_id, i.id, payment_channel, payment_purpose, amount,
  'reserve:'||i.organization_id||':'||i.id||':'||payment_channel||':'||payment_purpose||':'||gen_random_uuid()::text,
  now() + case when payment_channel='stripe' then interval '24 hours' else interval '7 days' end,
  auth.uid()
 ) returning * into created;
 update public.studio_payment_reservations
  set idempotency_key='reserve:'||created.id::text
  where id=created.id
  returning * into created;
 insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary, metadata)
 values (i.organization_id, auth.uid(), i.contact_id, 'payment_reservation', created.id, 'payment.reserved', 'Invoice payment reserved before collection', jsonb_build_object('channel', payment_channel, 'purpose', payment_purpose, 'amountCents', amount));
 return created;
end;$$;

create or replace function public.studio_reserve_invoice_payment(
  target_invoice_id uuid, payment_channel text, payment_purpose text
) returns public.studio_payment_reservations language sql security invoker set search_path='' as $$
 select studio_document_private.reserve_invoice_payment(target_invoice_id, payment_channel, payment_purpose);
$$;

create or replace function studio_document_private.attach_checkout_session(
  reservation_id uuid, session_id text, session_url text, session_expires_at timestamptz
) returns public.studio_payment_reservations
language plpgsql security definer set search_path='' as $$
declare r public.studio_payment_reservations%rowtype;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'service role required'; end if;
 if session_id is null or session_url is null then raise exception 'Checkout session persistence failed'; end if;
 select * into r from public.studio_payment_reservations where id=reservation_id for update;
 if not found or r.status<>'active' or r.channel<>'stripe' then raise exception 'Active Stripe reservation required'; end if;
 if r.stripe_session_id is not null and r.stripe_session_id is distinct from session_id then raise exception 'Reservation already bound to another Checkout session'; end if;
 update public.studio_payment_reservations
  set stripe_session_id=session_id, checkout_url=session_url, expires_at=coalesce(session_expires_at, expires_at)
  where id=r.id returning * into r;
 insert into public.studio_checkout_sessions(organization_id, invoice_id, purpose, amount_cents, stripe_session_id, status)
 values (r.organization_id, r.invoice_id, r.purpose, r.amount_cents, session_id, 'open')
 on conflict (stripe_session_id) do nothing;
 return r;
end;$$;

create or replace function public.studio_attach_checkout_session(
  reservation_id uuid, session_id text, session_url text, session_expires_at timestamptz
) returns public.studio_payment_reservations language sql security definer set search_path='' as $$
 select studio_document_private.attach_checkout_session(reservation_id, session_id, session_url, session_expires_at);
$$;

create or replace function studio_document_private.close_reservation(
  target_invoice_id uuid, expected_channel text, next_status text
) returns void language plpgsql security definer set search_path='' as $$
begin
 update public.studio_payment_reservations
  set status=next_status, closed_at=now()
  where invoice_id=target_invoice_id and status='active' and (expected_channel is null or channel=expected_channel);
end;$$;

create or replace function studio_document_private.expire_stripe_reservation(session_id text)
returns void language plpgsql security definer set search_path='' as $$
declare r public.studio_payment_reservations%rowtype;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'service role required'; end if;
 select * into r from public.studio_payment_reservations where stripe_session_id=session_id for update;
 if not found then
  update public.studio_checkout_sessions set status='expired' where stripe_session_id=session_id and status='open';
  return;
 end if;
 if r.status='active' then
  update public.studio_payment_reservations set status='expired', closed_at=now() where id=r.id;
 end if;
 update public.studio_checkout_sessions set status='expired' where stripe_session_id=session_id and status='open';
 insert into public.activity_logs(organization_id, contact_id, entity_type, entity_id, action, summary, metadata)
 select r.organization_id, i.contact_id, 'payment_reservation', r.id, 'payment.reservation_expired', 'Stripe Checkout reservation expired', jsonb_build_object('sessionId', session_id)
 from public.invoices i where i.id=r.invoice_id;
end;$$;

create or replace function public.studio_expire_stripe_reservation(session_id text)
returns void language sql security definer set search_path='' as $$
 select studio_document_private.expire_stripe_reservation(session_id);
$$;

create or replace function studio_document_private.release_zelle_reservation(target_invoice_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; r public.studio_payment_reservations%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into i from public.invoices where id=target_invoice_id and deleted_at is null for update;
 if not found or not public.is_portal_contact(i.organization_id, i.contact_id) then raise exception 'Invoice not found'; end if;
 select * into r from public.studio_payment_reservations where invoice_id=i.id and status='active' for update;
 if not found then return; end if;
 if r.channel<>'zelle' then raise exception 'Only an unused Zelle reservation can be released by the client'; end if;
 if exists(select 1 from public.studio_zelle_reports where invoice_id=i.id and status='pending') then
  raise exception 'A reported Zelle payment cannot be released until the studio decides it';
 end if;
 update public.studio_payment_reservations set status='released', closed_at=now() where id=r.id;
end;$$;

create or replace function public.studio_release_zelle_reservation(target_invoice_id uuid)
returns void language sql security invoker set search_path='' as $$
 select studio_document_private.release_zelle_reservation(target_invoice_id);
$$;

create or replace function studio_document_private.verify_pixieset_collection(
  target_invoice_id uuid, remaining_cents bigint, cancelled boolean
) returns public.studio_invoice_workflows
language plpgsql security definer set search_path='' as $$
declare w public.studio_invoice_workflows%rowtype; i public.invoices%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into i from public.invoices where id=target_invoice_id and deleted_at is null for update;
 if not found or not public.has_org_role(i.organization_id, array['owner','admin']::public.app_role[]) then raise exception 'Owner or admin verification required'; end if;
 select * into w from public.studio_invoice_workflows where invoice_id=i.id for update;
 if not found or w.route<>'pixieset' or w.external_reference is null then raise exception 'No active Pixieset invoice to verify'; end if;
 if cancelled then
  update public.studio_invoice_workflows set pixieset_cancelled_at=now(), pixieset_balance_cents=0, pixieset_balance_verified_at=now(), updated_at=now() where invoice_id=i.id returning * into w;
 else
  if remaining_cents is null or remaining_cents < 0 or remaining_cents > (i.balance_due*100)::bigint then raise exception 'Verified Pixieset balance is invalid'; end if;
  update public.studio_invoice_workflows set pixieset_balance_cents=remaining_cents, pixieset_balance_verified_at=now(), pixieset_cancelled_at=null, updated_at=now() where invoice_id=i.id returning * into w;
 end if;
 insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary, metadata)
 values (i.organization_id, auth.uid(), i.contact_id, 'invoice', i.id, 'payment.pixieset_verified_balance', 'Owner verified the external Pixieset balance or cancellation', jsonb_build_object('remainingCents', w.pixieset_balance_cents, 'cancelled', cancelled));
 return w;
end;$$;

create or replace function public.studio_verify_pixieset_collection(
  target_invoice_id uuid, remaining_cents bigint, cancelled boolean default false
) returns public.studio_invoice_workflows language sql security invoker set search_path='' as $$
 select studio_document_private.verify_pixieset_collection(target_invoice_id, remaining_cents, cancelled);
$$;

-- Recreate refund accounting so each Stripe refund ID is applied once.
create or replace function studio_document_private.record_verified_stripe_refund(
  org_id uuid, payment_intent_id text, refund_id text, amount_refunded numeric, refund_status text
) returns uuid language plpgsql security definer set search_path='' as $$
declare p public.payments%rowtype; i public.invoices%rowtype; refund_row public.refunds%rowtype; applied numeric; new_paid numeric; next_status text;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service role required'; end if;
  if refund_id is null or length(trim(refund_id))=0 then raise exception 'Refund id required'; end if;
  select * into p from public.payments where organization_id=org_id and stripe_payment_intent_id=payment_intent_id for update;
  if not found then raise exception 'payment not found'; end if;
  select * into refund_row from public.refunds where stripe_refund_id=refund_id for update;
  next_status := coalesce(refund_status, 'succeeded');
  if refund_row.id is null then
    if amount_refunded <= 0 or amount_refunded > p.amount then raise exception 'invalid refund amount'; end if;
    insert into public.refunds(organization_id, payment_id, amount, stripe_refund_id, status, processed_at, ledger_applied)
    values (org_id, p.id, amount_refunded, refund_id, next_status, case when next_status='succeeded' then now() end, false)
    returning * into refund_row;
  elsif refund_row.payment_id <> p.id or refund_row.amount <> amount_refunded then
    raise exception 'Conflicting refund evidence';
  end if;
  if refund_row.ledger_applied then return refund_row.id; end if;
  if next_status <> 'succeeded' then
    update public.refunds set status=next_status where id=refund_row.id;
    return refund_row.id;
  end if;
  select coalesce(sum(amount),0) into applied from public.refunds where payment_id=p.id and ledger_applied;
  if applied + refund_row.amount > p.amount then raise exception 'invalid refund amount'; end if;
  update public.refunds set status='succeeded', processed_at=coalesce(processed_at, now()), ledger_applied=true where id=refund_row.id;
  applied := applied + refund_row.amount;
  update public.payments set status=case when applied + p.dispute_amount_applied >= p.amount then 'refunded'::public.payment_status else 'partially_refunded'::public.payment_status end where id=p.id;
  select * into i from public.invoices where id=p.invoice_id for update;
  new_paid := greatest(i.amount_paid - refund_row.amount, 0);
  update public.invoices set amount_paid=new_paid,
    status=case when new_paid=0 then 'open'::public.invoice_status when new_paid=i.total then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end,
    paid_at=case when new_paid=i.total then paid_at else null end
  where id=i.id;
  update public.contacts set lifetime_value=greatest(lifetime_value-refund_row.amount,0) where id=p.contact_id;
  insert into public.activity_logs(organization_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (org_id, p.contact_id, 'refund', refund_row.id, 'payment.refunded', 'Stripe refund recorded', jsonb_build_object('amount', refund_row.amount, 'refundId', refund_id, 'appliedTotal', applied));
  return refund_row.id;
end;$$;

drop function if exists public.studio_record_stripe_dispute(uuid, text, text, text);
drop function if exists studio_document_private.record_stripe_dispute(uuid, text, text, text);

create or replace function studio_document_private.record_stripe_dispute(
  org_id uuid, payment_intent_id text, dispute_id text, dispute_status text, dispute_amount numeric default null
) returns void language plpgsql security definer set search_path='' as $$
declare p public.payments%rowtype; i public.invoices%rowtype; refunded numeric; reopen numeric; new_paid numeric;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service role required'; end if;
  select * into p from public.payments where organization_id=org_id and stripe_payment_intent_id=payment_intent_id for update;
  if not found then raise exception 'payment not found'; end if;
  select coalesce(sum(amount),0) into refunded from public.refunds where payment_id=p.id and ledger_applied;
  if dispute_status = 'lost' and p.dispute_amount_applied = 0 then
    reopen := least(coalesce(dispute_amount, p.amount), greatest(p.amount - refunded, 0));
    if reopen > 0 then
      select * into i from public.invoices where id=p.invoice_id for update;
      new_paid := greatest(i.amount_paid - reopen, 0);
      update public.invoices set amount_paid=new_paid,
        status=case when new_paid=0 then 'open'::public.invoice_status when new_paid=i.total then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end,
        paid_at=case when new_paid=i.total then paid_at else null end
      where id=i.id;
      update public.contacts set lifetime_value=greatest(lifetime_value-reopen,0) where id=p.contact_id;
      update public.payments set dispute_status=$4, dispute_amount_applied=reopen, status=case when refunded + reopen >= p.amount then 'refunded'::public.payment_status else 'partially_refunded'::public.payment_status end where id=p.id;
    else
      update public.payments set dispute_status=$4 where id=p.id;
    end if;
  elsif dispute_status in ('won','warning_closed') and p.dispute_amount_applied > 0 then
    select * into i from public.invoices where id=p.invoice_id for update;
    new_paid := i.amount_paid + p.dispute_amount_applied;
    if new_paid > i.total then raise exception 'dispute restoration exceeds invoice total'; end if;
    update public.invoices set amount_paid=new_paid,
      status=case when new_paid=i.total then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end,
      paid_at=case when new_paid=i.total then coalesce(paid_at, now()) else paid_at end
    where id=i.id;
    update public.contacts set lifetime_value=lifetime_value+p.dispute_amount_applied where id=p.contact_id;
    update public.payments set dispute_status=$4, dispute_amount_applied=0, status=case when refunded=0 then 'succeeded'::public.payment_status else 'partially_refunded'::public.payment_status end where id=p.id;
  else
    update public.payments set dispute_status=$4 where id=p.id;
  end if;
  insert into public.activity_logs(organization_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (org_id, p.contact_id, 'payment', p.id, 'payment.disputed', 'Stripe dispute updated', jsonb_build_object('disputeId', dispute_id, 'status', dispute_status, 'amount', dispute_amount));
end;$$;

create or replace function public.studio_record_stripe_dispute(
  org_id uuid, payment_intent_id text, dispute_id text, dispute_status text, dispute_amount numeric default null
) returns void language sql security definer set search_path='' as $$
  select studio_document_private.record_stripe_dispute(org_id, payment_intent_id, dispute_id, dispute_status, dispute_amount);
$$;

create or replace function studio_document_private.record_verified_stripe_payment(
  org_id uuid, target_invoice_id uuid, payment_intent_id text, charge_id text,
  amount_received numeric, currency_code text, paid_timestamp timestamptz, method_name text, payment_purpose text
) returns uuid language plpgsql security definer set search_path='' as $$
declare target_invoice public.invoices%rowtype; created_payment_id uuid; receipt text; reserved public.studio_payment_reservations%rowtype;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service role required'; end if;
  if method_name not in ('card','link','apple_pay','google_pay') then raise exception 'Unsupported Stripe method'; end if;
  select * into target_invoice from public.invoices where id=target_invoice_id and organization_id=org_id and deleted_at is null for update;
  if not found then raise exception 'invoice not found'; end if;
  select id into created_payment_id from public.payments where stripe_payment_intent_id=payment_intent_id;
  if created_payment_id is not null then return created_payment_id; end if;
  if amount_received <= 0 or upper(currency_code) <> target_invoice.currency then raise exception 'invalid payment amount or currency'; end if;
  if target_invoice.status not in ('open','partially_paid','past_due') then raise exception 'invoice is not payable'; end if;
  if amount_received > target_invoice.balance_due then raise exception 'payment exceeds invoice balance'; end if;
  select * into reserved from public.studio_payment_reservations where invoice_id=target_invoice_id and status='active' for update;
  if found and reserved.channel <> 'stripe' then raise exception 'A competing payment reservation is active'; end if;
  receipt := studio_document_private.next_receipt_number(org_id, target_invoice.number);
  insert into public.payments(organization_id, invoice_id, contact_id, amount, currency, status, method, stripe_payment_intent_id, stripe_charge_id, received_at, purpose, receipt_number, wallet_type)
  values (org_id, target_invoice_id, target_invoice.contact_id, amount_received, upper(currency_code), 'succeeded', method_name, payment_intent_id, charge_id, coalesce(paid_timestamp, now()), payment_purpose, receipt, case when method_name='card' then null else method_name end)
  returning id into created_payment_id;
  perform studio_document_private.apply_invoice_payment(target_invoice, amount_received, paid_timestamp);
  insert into public.activity_logs(organization_id, contact_id, project_id, entity_type, entity_id, action, summary, metadata)
  values (org_id, target_invoice.contact_id, target_invoice.project_id, 'payment', created_payment_id, 'payment.succeeded', 'Stripe payment received', jsonb_build_object('amount', amount_received, 'currency', upper(currency_code), 'receipt', receipt, 'purpose', payment_purpose));
  insert into public.automation_runs(organization_id, automation_id, entity_type, entity_id, deduplication_key)
  select org_id, a.id, 'contact', target_invoice.contact_id, concat('payment:', created_payment_id, ':automation:', a.id)
  from public.automations a where a.organization_id=org_id and a.enabled and not a.test_mode and a.trigger_type='payment.received'
  on conflict (organization_id, deduplication_key) do nothing;
  update public.studio_checkout_sessions set status='complete' where invoice_id=target_invoice_id and status='open';
  perform studio_document_private.close_reservation(target_invoice_id, 'stripe', 'settled');
  return created_payment_id;
end;$$;

create or replace function studio_document_private.report_zelle_payment(
  target_invoice_id uuid, request_id uuid, payment_purpose text, confirmation_note text, confirmation_file uuid
) returns public.studio_zelle_reports language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; w public.studio_invoice_workflows%rowtype; settings public.studio_payment_settings%rowtype; existing public.studio_zelle_reports%rowtype; report public.studio_zelle_reports%rowtype; reserved public.studio_payment_reservations%rowtype; amount bigint; deposit bigint; f public.files%rowtype;
begin
  if auth.uid() is null or request_id is null or payment_purpose not in ('deposit','remaining','full') then raise exception 'Invalid Zelle report'; end if;
  select * into i from public.invoices where id=target_invoice_id and deleted_at is null for update;
  if not found or not public.is_portal_contact(i.organization_id, i.contact_id) then raise exception 'Invoice not found'; end if;
  select * into existing from public.studio_zelle_reports r where r.organization_id=i.organization_id and r.request_id=$2;
  if found then
    if existing.invoice_id<>i.id or existing.contact_id<>i.contact_id or existing.purpose<>payment_purpose then raise exception 'Conflicting Zelle request'; end if;
    return existing;
  end if;
  select * into reserved from public.studio_payment_reservations where invoice_id=i.id and status='active' for update;
  if not found or reserved.channel<>'zelle' or reserved.purpose<>payment_purpose then raise exception 'Reserve Zelle before reporting a payment'; end if;
  select * into w from public.studio_invoice_workflows where invoice_id=i.id;
  if found and w.state<>'open' then raise exception 'Invoice is not open for payment'; end if;
  if i.status not in ('open','partially_paid','past_due') or i.balance_due<=0 then raise exception 'Invoice is not payable'; end if;
  select * into settings from public.studio_payment_settings where organization_id=i.organization_id;
  if not found or not settings.zelle_enabled or not settings.zelle_verified then raise exception 'Zelle is not configured for this studio'; end if;
  if exists(select 1 from public.studio_zelle_reports where invoice_id=i.id and status='pending') then raise exception 'A Zelle payment is already awaiting verification'; end if;
  select coalesce((w.snapshot->>'depositCents')::bigint,0) into deposit;
  amount := studio_document_private.payable_cents(i, deposit, payment_purpose);
  if amount <> reserved.amount_cents then raise exception 'Reserved Zelle amount no longer matches the invoice'; end if;
  if confirmation_file is not null then
    select * into f from public.files where id=confirmation_file and organization_id=i.organization_id and contact_id=i.contact_id and deleted_at is null;
    if not found or f.upload_status<>'ready' or f.category<>'zelle_confirmation' then raise exception 'Confirmation file is not available'; end if;
  end if;
  insert into public.studio_zelle_reports(organization_id, invoice_id, contact_id, request_id, purpose, amount_cents, invoice_reference, confirmation_note, confirmation_file_id, reported_by)
  values (i.organization_id, i.id, i.contact_id, request_id, payment_purpose, amount, i.number, nullif(trim(coalesce(confirmation_note,'')), ''), confirmation_file, auth.uid())
  returning * into report;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (i.organization_id, auth.uid(), i.contact_id, 'zelle_report', report.id, 'payment.zelle_reported', 'Client reported a Zelle payment; awaiting bank verification', jsonb_build_object('amountCents', amount, 'purpose', payment_purpose, 'reservationId', reserved.id));
  return report;
end;$$;

drop function if exists public.studio_verify_zelle_payment(uuid, uuid, text, bigint);
drop function if exists studio_document_private.verify_zelle_payment(uuid, uuid, text, bigint);
drop function if exists public.studio_reject_zelle_payment(uuid, uuid, text);
drop function if exists studio_document_private.reject_zelle_payment(uuid, uuid, text);

create or replace function studio_document_private.verify_zelle_payment(
  report_id uuid, request_id uuid, bank_reference text, confirmed_amount_cents bigint, target_invoice_id uuid, org_id uuid
) returns public.studio_zelle_reports language plpgsql security definer set search_path='' as $$
declare report public.studio_zelle_reports%rowtype; i public.invoices%rowtype; recorded_payment uuid; receipt text; role_name text; deposit bigint; expected bigint;
begin
  if auth.uid() is null or request_id is null then raise exception 'Authentication required'; end if;
  select * into report from public.studio_zelle_reports where id=report_id for update;
  if not found or report.organization_id is distinct from org_id or report.invoice_id is distinct from target_invoice_id then raise exception 'Zelle report not found'; end if;
  if not public.has_org_role(report.organization_id, array['owner','admin']::public.app_role[]) then raise exception 'Owner or admin verification required'; end if;
  if report.status='verified' then return report; end if;
  if report.status<>'pending' then raise exception 'Zelle report is not pending'; end if;
  if bank_reference is null or bank_reference !~ '^DEMO-[A-Z0-9-]{1,80}$' then raise exception 'Test mode requires a DEMO- bank reference'; end if;
  if confirmed_amount_cents is distinct from report.amount_cents then raise exception 'Verified amount must match the reported invoice amount'; end if;
  select * into i from public.invoices where id=report.invoice_id and organization_id=report.organization_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  select coalesce((w.snapshot->>'depositCents')::bigint,0) into deposit from public.studio_invoice_workflows w where w.invoice_id=i.id;
  expected := studio_document_private.payable_cents(i, deposit, report.purpose);
  if expected is distinct from report.amount_cents then raise exception 'Zelle purpose no longer matches the invoice balance'; end if;
  if i.balance_due < report.amount_cents::numeric/100 then raise exception 'payment exceeds invoice balance'; end if;
  receipt := studio_document_private.next_receipt_number(i.organization_id, i.number);
  insert into public.payments(organization_id, invoice_id, contact_id, amount, currency, status, method, external_reference, recorded_by, received_at, purpose, receipt_number)
  values (i.organization_id, i.id, i.contact_id, report.amount_cents::numeric/100, i.currency, 'succeeded', 'zelle_verified', bank_reference, auth.uid(), now(), report.purpose, receipt)
  returning id into recorded_payment;
  perform studio_document_private.apply_invoice_payment(i, report.amount_cents::numeric/100, now());
  update public.studio_zelle_reports set status='verified', verified_by=auth.uid(), bank_reference=$3, payment_id=recorded_payment, decided_at=now() where id=report.id returning * into report;
  perform studio_document_private.close_reservation(i.id, 'zelle', 'settled');
  select role::text into role_name from public.organization_members where organization_id=i.organization_id and user_id=auth.uid() and status='active';
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (i.organization_id, auth.uid(), i.contact_id, 'payment', recorded_payment, 'payment.zelle_verified', 'Owner verified Zelle payment against the bank transaction', jsonb_build_object('bankReference', bank_reference, 'role', role_name, 'receipt', receipt, 'invoiceId', i.id, 'purpose', report.purpose));
  return report;
end;$$;

create or replace function public.studio_verify_zelle_payment(
  report_id uuid, request_id uuid, bank_reference text, confirmed_amount_cents bigint, target_invoice_id uuid, org_id uuid
) returns public.studio_zelle_reports language sql security invoker set search_path='' as $$
  select studio_document_private.verify_zelle_payment(report_id, request_id, bank_reference, confirmed_amount_cents, target_invoice_id, org_id);
$$;

create or replace function studio_document_private.reject_zelle_payment(report_id uuid, request_id uuid, reason text, target_invoice_id uuid, org_id uuid)
returns public.studio_zelle_reports language plpgsql security definer set search_path='' as $$
declare report public.studio_zelle_reports%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into report from public.studio_zelle_reports where id=report_id for update;
  if not found or report.organization_id is distinct from org_id or report.invoice_id is distinct from target_invoice_id then raise exception 'Zelle report not found'; end if;
  if not public.has_org_role(report.organization_id, array['owner','admin']::public.app_role[]) then raise exception 'Owner or admin verification required'; end if;
  if report.status='rejected' then return report; end if;
  if report.status<>'pending' then raise exception 'Zelle report is not pending'; end if;
  update public.studio_zelle_reports set status='rejected', verified_by=auth.uid(), decided_at=now(), confirmation_note=concat_ws(' · ', confirmation_note, nullif(trim(coalesce(reason,'')), '')) where id=report.id returning * into report;
  perform studio_document_private.close_reservation(report.invoice_id, 'zelle', 'released');
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary)
  values (report.organization_id, auth.uid(), report.contact_id, 'zelle_report', report.id, 'payment.zelle_rejected', 'Owner rejected a reported Zelle payment');
  return report;
end;$$;

create or replace function public.studio_reject_zelle_payment(report_id uuid, request_id uuid, reason text, target_invoice_id uuid, org_id uuid)
returns public.studio_zelle_reports language sql security invoker set search_path='' as $$
  select studio_document_private.reject_zelle_payment(report_id, request_id, reason, target_invoice_id, org_id);
$$;

create or replace function public.studio_record_pixieset_payment(org_id uuid,target_invoice_id uuid,external_invoice text,receipt_reference text,amount_cents bigint,currency_code text,received_at timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; w public.studio_invoice_workflows%rowtype; p public.payments%rowtype; payment_id uuid; slug text; receipt text; reserved public.studio_payment_reservations%rowtype;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Verified service required'; end if;
 if receipt_reference is null or length(trim(receipt_reference)) not between 1 and 160 or amount_cents is null or amount_cents<=0 or received_at is null then raise exception 'Invalid receipt'; end if;
 select * into i from public.invoices where id=target_invoice_id and organization_id=org_id and deleted_at is null for update;
 if not found then raise exception 'Invoice not found'; end if;
 select o.slug into slug from public.organizations o where o.id=org_id;
 if slug is distinct from 'ec-creative-studios' then raise exception 'Pixieset collection is limited to EC Creative Studios'; end if;
 select * into reserved from public.studio_payment_reservations where invoice_id=i.id and status='active' for update;
 if found and reserved.channel <> 'pixieset' then raise exception 'A competing payment reservation is active'; end if;
 select * into w from public.studio_invoice_workflows where invoice_id=i.id and organization_id=org_id;
 if not found or w.route<>'pixieset' or w.state<>'open' or w.external_reference is distinct from external_invoice or trim(i.currency) is distinct from upper(currency_code) then raise exception 'Payment does not match verified Pixieset invoice'; end if;
 if w.pixieset_cancelled_at is not null then raise exception 'Cancelled Pixieset invoice cannot collect payment'; end if;
 select * into p from public.payments where organization_id=org_id and method='pixieset_verified' and external_reference=trim(receipt_reference);
 if found then
  if p.invoice_id<>i.id or p.amount<>amount_cents::numeric/100 or p.currency<>i.currency then raise exception 'Conflicting receipt'; end if; return p.id;
 end if;
 if i.status not in ('open','partially_paid','past_due') or amount_cents::numeric/100>i.balance_due then raise exception 'Invalid payable balance'; end if;
 receipt := studio_document_private.next_receipt_number(org_id, i.number);
 insert into public.payments(organization_id,invoice_id,contact_id,amount,currency,status,method,external_reference,received_at,receipt_number)
 values(org_id,i.id,i.contact_id,amount_cents::numeric/100,i.currency,'succeeded','pixieset_verified',trim(receipt_reference),received_at,receipt) returning id into payment_id;
 perform studio_document_private.apply_invoice_payment(i, amount_cents::numeric/100, received_at);
 insert into public.activity_logs(organization_id,contact_id,entity_type,entity_id,action,summary,metadata) values(org_id,i.contact_id,'payment',payment_id,'payment.succeeded','Verified Pixieset payment received',jsonb_build_object('amountCents',amount_cents,'currency',currency_code,'receipt',receipt));
 return payment_id;
end;$$;

create or replace function studio_document_private.advance_opportunity_stage(target_contact_id uuid, org_id uuid, stage_slug text)
returns void language plpgsql security definer set search_path='' as $$
declare opp public.opportunities%rowtype; next_stage public.pipeline_stages%rowtype; current_pos integer;
begin
 select * into opp from public.opportunities where organization_id=org_id and contact_id=target_contact_id and deleted_at is null order by created_at desc limit 1 for update;
 if not found then return; end if;
 select * into next_stage from public.pipeline_stages where organization_id=org_id and pipeline_id=opp.pipeline_id and slug=stage_slug;
 if not found then return; end if;
 select position into current_pos from public.pipeline_stages where id=opp.stage_id;
 if current_pos is not null and current_pos >= next_stage.position then return; end if;
 update public.opportunities set stage_id=next_stage.id, last_stage_changed_at=now(), probability=next_stage.probability, updated_at=now() where id=opp.id;
end;$$;

create or replace function studio_document_private.proposal_stage_progress()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status in ('sent','viewed','accepted') and (tg_op='INSERT' or old.status is distinct from new.status) then
  perform studio_document_private.advance_opportunity_stage(new.contact_id, new.organization_id, 'proposal-sent');
 end if;
 return new;
end;$$;
drop trigger if exists studio_proposal_stage_progress on public.proposals;
create trigger studio_proposal_stage_progress after insert or update of status on public.proposals
for each row execute function studio_document_private.proposal_stage_progress();

create or replace function public.staff_send_proposal(target_proposal_id uuid)
returns public.proposals language plpgsql security definer set search_path = '' as $$
declare proposal public.proposals%rowtype;
begin
  select * into proposal from public.proposals where id = target_proposal_id and deleted_at is null for update;
  if not found or not public.has_org_role(proposal.organization_id, array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'proposal not found'; end if;
  if proposal.status not in ('draft','sent') then raise exception 'proposal cannot be sent'; end if;
  if proposal.status = 'draft' then
    update public.proposals set status = 'sent', sent_at = now() where id = proposal.id returning * into proposal;
    insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary)
    values (proposal.organization_id, auth.uid(), proposal.contact_id, 'proposal', proposal.id, 'proposal.sent', concat(proposal.number, ' sent'));
  end if;
  perform studio_document_private.advance_opportunity_stage(proposal.contact_id, proposal.organization_id, 'proposal-sent');
  return proposal;
end;$$;

create or replace function studio_document_private.update_builder_quote(
  target_proposal_id uuid, proposal_title text, lines jsonb, deposit_bps integer, request_id uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare p public.proposals%rowtype; l jsonb; line_kind text; qty numeric; unit_cents bigint; amount numeric:=0; package_count integer:=0; selected_packages integer:=0; pos integer:=0; item_name text; item_desc text; chosen boolean; catalog_id uuid; catalog public.packages%rowtype;
begin
 if auth.uid() is null or request_id is null then raise exception 'Invalid quote'; end if;
 select * into p from public.proposals where id=target_proposal_id and deleted_at is null for update;
 if not found or not public.has_org_role(p.organization_id,array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'Quote unavailable'; end if;
 if p.studio_request_id is null then raise exception 'Not a builder quote'; end if;
 if p.status <> 'draft' then raise exception 'Only draft quotes can be edited'; end if;
 if deposit_bps is null or deposit_bps not between 0 and 10000 or proposal_title is null or length(trim(proposal_title)) not between 1 and 180 or jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) not between 1 and 30 then raise exception 'Invalid quote'; end if;
 delete from public.proposal_items where proposal_id=p.id and organization_id=p.organization_id;
 for l in select value from jsonb_array_elements(lines) loop
  line_kind:=l->>'kind'; qty:=(l->>'quantity')::numeric; unit_cents:=(l->>'unitPriceCents')::bigint; item_name:=trim(l->>'name'); item_desc:=nullif(trim(l->>'description'),''); chosen:=coalesce((l->>'selected')::boolean,false); catalog_id:=nullif(l->>'catalogId','')::uuid;
  if line_kind is null or line_kind not in ('package','addon','required') or qty is null or qty<=0 or qty>1000 or qty<>round(qty,2) or unit_cents is null or unit_cents<0 or unit_cents>100000000 or item_name is null or length(item_name) not between 1 and 180 or length(coalesce(item_desc,''))>2000 then raise exception 'Invalid quote line'; end if;
  if line_kind='package' then package_count:=package_count+1; if qty<>1 then raise exception 'Package quantity must be one'; end if; if chosen then selected_packages:=selected_packages+1; end if; end if;
  if line_kind='required' then chosen:=true; end if;
  if catalog_id is not null then
   select * into catalog from public.packages where id=catalog_id and organization_id=p.organization_id and is_active;
   if not found then raise exception 'Catalog item not available'; end if;
  elsif coalesce((l->>'saveCatalog')::boolean,false) and line_kind in ('package','addon') then
   if not public.has_org_role(p.organization_id,array['owner','admin']::public.app_role[]) then raise exception 'Only owner/admin may save catalog prices'; end if;
   insert into public.packages(organization_id,name,description,price,details) values(p.organization_id,item_name,item_desc,unit_cents/100.0,jsonb_build_object('studioQuoteKind',line_kind)) returning id into catalog_id;
  end if;
  insert into public.proposal_items(organization_id,proposal_id,package_id,name,description,quantity,unit_price,is_optional,is_selected,position,studio_choice_kind)
  values(p.organization_id,p.id,catalog_id,item_name,item_desc,qty,unit_cents/100.0,line_kind<>'required',chosen,pos,line_kind);
  if chosen then amount:=amount+round(qty*unit_cents/100.0,2); end if; pos:=pos+1;
 end loop;
 if package_count<1 or selected_packages<>1 or amount<=0 then raise exception 'Choose exactly one default package and a positive total'; end if;
 update public.proposals set title=trim(proposal_title), subtotal=amount, total=amount, studio_deposit_bps=deposit_bps, version=version+1, studio_request_hash=md5(jsonb_build_array(p.contact_id,p.opportunity_id,proposal_title,lines,deposit_bps)::text) where id=p.id;
 insert into public.activity_logs(organization_id,actor_user_id,contact_id,entity_type,entity_id,action,summary) values(p.organization_id,auth.uid(),p.contact_id,'proposal',p.id,'proposal.updated','Draft builder quote edited');
 return p.id;
end;$$;

create or replace function public.studio_update_builder_quote(
  target_proposal_id uuid, proposal_title text, lines jsonb, deposit_bps integer, request_id uuid
) returns uuid language sql security invoker set search_path='' as $$
 select studio_document_private.update_builder_quote(target_proposal_id, proposal_title, lines, deposit_bps, request_id);
$$;

create or replace function studio_document_private.select_builder_quote(target_proposal_id uuid,expected_version integer,selected_optional_ids uuid[],accept_quote boolean) returns public.proposals language plpgsql security definer set search_path='' as $$
declare p public.proposals%rowtype; chosen uuid[]; old_choices uuid[]; base numeric; org_slug text; actor_name text;
begin
 if auth.uid() is null or expected_version is null or selected_optional_ids is null or cardinality(selected_optional_ids)>30 or accept_quote is null then raise exception 'Invalid selection';end if;
 select * into p from public.proposals where id=target_proposal_id and deleted_at is null for update;
 if not found then raise exception 'Quote unavailable';end if;
 select slug into org_slug from public.organizations where id=p.organization_id and deleted_at is null;
 if org_slug='ec-creative-studios' then if not public.is_portal_contact(p.organization_id,p.contact_id) then raise exception 'Quote unavailable';end if;
 elsif org_slug='the-story-room' then if not public.has_org_role(p.organization_id,array['owner','admin']::public.app_role[]) then raise exception 'Quote unavailable';end if;
 else raise exception 'Quote unavailable';end if;
 if p.studio_request_id is null then raise exception 'Not a builder quote';end if;
 select coalesce(array_agg(distinct x order by x),'{}'::uuid[]) into chosen from unnest(selected_optional_ids) x;
 if cardinality(chosen)<>cardinality(selected_optional_ids) or exists(select 1 from unnest(chosen) x where x is null or not exists(select 1 from public.proposal_items pi where pi.id=x and pi.proposal_id=p.id and pi.organization_id=p.organization_id and pi.is_optional)) then raise exception 'Invalid quote selection';end if;
 if (select count(*) from public.proposal_items where proposal_id=p.id and studio_choice_kind='package' and id=any(chosen))<>1 then raise exception 'Select exactly one package';end if;
 select coalesce(array_agg(id order by id),'{}'::uuid[]) into old_choices from public.proposal_items where proposal_id=p.id and is_optional and is_selected;
 if p.status='accepted' then if accept_quote and old_choices=chosen and expected_version in (p.version,p.version-1) then return p;end if;raise exception 'Accepted quote locked';end if;
 if p.version<>expected_version then raise exception 'Quote changed; refresh';end if;
 if p.status not in ('sent','viewed') or (p.expires_at is not null and p.expires_at<now()) then raise exception 'Quote unavailable';end if;
 select sum(round(quantity*unit_price,2)) into base from public.proposal_items where proposal_id=p.id and organization_id=p.organization_id and (not is_optional or id=any(chosen));
 if base is null or base<=0 or p.discount_total<>0 or p.tax_total<>0 then raise exception 'Invalid quote total';end if;
 update public.proposal_items set is_selected=id=any(chosen) where proposal_id=p.id and is_optional;
 if accept_quote then
  select trim(concat_ws(' ',first_name,last_name)) into actor_name from public.contacts where id=p.contact_id and organization_id=p.organization_id;
  update public.proposals set version=version+1,subtotal=base,total=base,status='accepted',accepted_at=now(),accepted_by_name=case when org_slug='the-story-room' then 'Studio staff (internal)' else actor_name end where id=p.id returning * into p;
  perform studio_document_private.advance_opportunity_stage(p.contact_id, p.organization_id, 'proposal-sent');
 else
  update public.proposals set version=version+1,subtotal=base,total=base where id=p.id returning * into p;
 end if;
 insert into public.activity_logs(organization_id,actor_user_id,contact_id,entity_type,entity_id,action,summary) values(p.organization_id,auth.uid(),p.contact_id,'proposal',p.id,case when accept_quote then 'proposal.accepted' else 'proposal.selection.saved' end,'Test quote choices saved; no live automations');
 return p;
end;$$;

create or replace function studio_document_private.simulate_staging_payment_event(
  target_invoice_id uuid, event_kind text, amount_cents bigint
) returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; p public.payments%rowtype; intent text;
begin
 if auth.uid() is null or not exists(select 1 from public.studio_staging_flags where simulations_enabled) then raise exception 'Staging simulations are disabled'; end if;
 select * into i from public.invoices where id=target_invoice_id and deleted_at is null for update;
 if not found or not public.has_org_role(i.organization_id, array['owner','admin']::public.app_role[]) then raise exception 'Owner or admin access required'; end if;
 if event_kind not in ('payment_failed','refund','dispute_lost','dispute_won') then raise exception 'Unknown simulation'; end if;
 if event_kind='payment_failed' then
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (i.organization_id, auth.uid(), i.contact_id, 'invoice', i.id, 'payment.failed', 'Staging simulated Stripe payment failure', jsonb_build_object('amountCents', amount_cents));
  return jsonb_build_object('ok', true, 'kind', event_kind);
 end if;
 select * into p from public.payments where invoice_id=i.id and organization_id=i.organization_id and stripe_payment_intent_id is not null and status in ('succeeded','partially_refunded') order by created_at desc limit 1 for update;
 if not found then raise exception 'Verified Stripe payment required'; end if;
 intent := p.stripe_payment_intent_id;
 if event_kind='refund' then
  if amount_cents is null or amount_cents<=0 then raise exception 'Invalid refund amount'; end if;
  perform studio_document_private.record_verified_stripe_refund(i.organization_id, intent, 're_demo_'||replace(gen_random_uuid()::text,'-',''), amount_cents::numeric/100, 'succeeded');
 elsif event_kind='dispute_lost' then
  perform studio_document_private.record_stripe_dispute(i.organization_id, intent, 'dp_demo_'||replace(gen_random_uuid()::text,'-',''), 'lost', coalesce(amount_cents, (p.amount*100)::bigint)::numeric/100);
 else
  perform studio_document_private.record_stripe_dispute(i.organization_id, intent, 'dp_demo_'||replace(gen_random_uuid()::text,'-',''), 'won', coalesce(amount_cents, (p.dispute_amount_applied*100)::bigint)::numeric/100);
 end if;
 return jsonb_build_object('ok', true, 'kind', event_kind, 'paymentIntentId', intent);
end;$$;

create or replace function public.studio_simulate_staging_payment_event(
  target_invoice_id uuid, event_kind text, amount_cents bigint default null
) returns jsonb language sql security invoker set search_path='' as $$
 select studio_document_private.simulate_staging_payment_event(target_invoice_id, event_kind, amount_cents);
$$;

-- Simulation runs as the owner, so refund/dispute helpers must allow that path
-- only through the staging wrapper. Re-check service role OR staging owner.
create or replace function studio_document_private.record_verified_stripe_refund(
  org_id uuid, payment_intent_id text, refund_id text, amount_refunded numeric, refund_status text
) returns uuid language plpgsql security definer set search_path='' as $$
declare p public.payments%rowtype; i public.invoices%rowtype; refund_row public.refunds%rowtype; applied numeric; new_paid numeric; next_status text;
begin
  if auth.role() is distinct from 'service_role' and not (auth.uid() is not null and public.has_org_role(org_id, array['owner','admin']::public.app_role[]) and exists(select 1 from public.studio_staging_flags where simulations_enabled) and refund_id like 're_demo_%') then
    raise exception 'service role required';
  end if;
  if refund_id is null or length(trim(refund_id))=0 then raise exception 'Refund id required'; end if;
  select * into p from public.payments where organization_id=org_id and stripe_payment_intent_id=payment_intent_id for update;
  if not found then raise exception 'payment not found'; end if;
  select * into refund_row from public.refunds where stripe_refund_id=refund_id for update;
  next_status := coalesce(refund_status, 'succeeded');
  if refund_row.id is null then
    if amount_refunded <= 0 or amount_refunded > p.amount then raise exception 'invalid refund amount'; end if;
    insert into public.refunds(organization_id, payment_id, amount, stripe_refund_id, status, processed_at, ledger_applied)
    values (org_id, p.id, amount_refunded, refund_id, next_status, case when next_status='succeeded' then now() end, false)
    returning * into refund_row;
  elsif refund_row.payment_id <> p.id or refund_row.amount <> amount_refunded then
    raise exception 'Conflicting refund evidence';
  end if;
  if refund_row.ledger_applied then return refund_row.id; end if;
  if next_status <> 'succeeded' then
    update public.refunds set status=next_status where id=refund_row.id;
    return refund_row.id;
  end if;
  select coalesce(sum(amount),0) into applied from public.refunds where payment_id=p.id and ledger_applied;
  if applied + refund_row.amount > p.amount then raise exception 'invalid refund amount'; end if;
  update public.refunds set status='succeeded', processed_at=coalesce(processed_at, now()), ledger_applied=true where id=refund_row.id;
  applied := applied + refund_row.amount;
  update public.payments set status=case when applied + p.dispute_amount_applied >= p.amount then 'refunded'::public.payment_status else 'partially_refunded'::public.payment_status end where id=p.id;
  select * into i from public.invoices where id=p.invoice_id for update;
  new_paid := greatest(i.amount_paid - refund_row.amount, 0);
  update public.invoices set amount_paid=new_paid,
    status=case when new_paid=0 then 'open'::public.invoice_status when new_paid=i.total then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end,
    paid_at=case when new_paid=i.total then paid_at else null end
  where id=i.id;
  update public.contacts set lifetime_value=greatest(lifetime_value-refund_row.amount,0) where id=p.contact_id;
  insert into public.activity_logs(organization_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (org_id, p.contact_id, 'refund', refund_row.id, 'payment.refunded', 'Stripe refund recorded', jsonb_build_object('amount', refund_row.amount, 'refundId', refund_id, 'appliedTotal', applied));
  return refund_row.id;
end;$$;

create or replace function studio_document_private.record_stripe_dispute(
  org_id uuid, payment_intent_id text, dispute_id text, dispute_status text, dispute_amount numeric default null
) returns void language plpgsql security definer set search_path='' as $$
declare p public.payments%rowtype; i public.invoices%rowtype; refunded numeric; reopen numeric; new_paid numeric;
begin
  if auth.role() is distinct from 'service_role' and not (auth.uid() is not null and public.has_org_role(org_id, array['owner','admin']::public.app_role[]) and exists(select 1 from public.studio_staging_flags where simulations_enabled) and dispute_id like 'dp_demo_%') then
    raise exception 'service role required';
  end if;
  select * into p from public.payments where organization_id=org_id and stripe_payment_intent_id=payment_intent_id for update;
  if not found then raise exception 'payment not found'; end if;
  select coalesce(sum(amount),0) into refunded from public.refunds where payment_id=p.id and ledger_applied;
  if dispute_status = 'lost' and p.dispute_amount_applied = 0 then
    reopen := least(coalesce(dispute_amount, p.amount), greatest(p.amount - refunded, 0));
    if reopen > 0 then
      select * into i from public.invoices where id=p.invoice_id for update;
      new_paid := greatest(i.amount_paid - reopen, 0);
      update public.invoices set amount_paid=new_paid,
        status=case when new_paid=0 then 'open'::public.invoice_status when new_paid=i.total then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end,
        paid_at=case when new_paid=i.total then paid_at else null end
      where id=i.id;
      update public.contacts set lifetime_value=greatest(lifetime_value-reopen,0) where id=p.contact_id;
      update public.payments set dispute_status=$4, dispute_amount_applied=reopen, status=case when refunded + reopen >= p.amount then 'refunded'::public.payment_status else 'partially_refunded'::public.payment_status end where id=p.id;
    else
      update public.payments set dispute_status=$4 where id=p.id;
    end if;
  elsif dispute_status in ('won','warning_closed') and p.dispute_amount_applied > 0 then
    select * into i from public.invoices where id=p.invoice_id for update;
    new_paid := i.amount_paid + p.dispute_amount_applied;
    if new_paid > i.total then raise exception 'dispute restoration exceeds invoice total'; end if;
    update public.invoices set amount_paid=new_paid,
      status=case when new_paid=i.total then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end,
      paid_at=case when new_paid=i.total then coalesce(paid_at, now()) else paid_at end
    where id=i.id;
    update public.contacts set lifetime_value=lifetime_value+p.dispute_amount_applied where id=p.contact_id;
    update public.payments set dispute_status=$4, dispute_amount_applied=0, status=case when refunded=0 then 'succeeded'::public.payment_status else 'partially_refunded'::public.payment_status end where id=p.id;
  else
    update public.payments set dispute_status=$4 where id=p.id;
  end if;
  insert into public.activity_logs(organization_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (org_id, p.contact_id, 'payment', p.id, 'payment.disputed', 'Stripe dispute updated', jsonb_build_object('disputeId', dispute_id, 'status', dispute_status, 'amount', dispute_amount));
end;$$;

create or replace function studio_document_private.payment_guard()
returns trigger language plpgsql security definer set search_path='' as $$
declare w public.studio_invoice_workflows%rowtype; target uuid; slug text;
begin
 if tg_op='UPDATE' and new.invoice_id<>old.invoice_id then raise exception 'Payment cannot be reassigned'; end if;
 target:=case when tg_op='DELETE' then old.invoice_id else new.invoice_id end;
 perform 1 from public.invoices where id=target for update;
 select * into w from public.studio_invoice_workflows where invoice_id=target;
 if not found then if tg_op='DELETE' then return old; end if; return new; end if;
 if tg_op='UPDATE' and (to_jsonb(new)-'status'-'dispute_status'-'dispute_amount_applied'-'updated_at')=(to_jsonb(old)-'status'-'dispute_status'-'dispute_amount_applied'-'updated_at') and new.status in ('succeeded','refunded','partially_refunded') then
  if auth.role()='service_role' and old.stripe_payment_intent_id is not null then return new; end if;
  if auth.uid() is not null and public.has_org_role(old.organization_id, array['owner','admin']::public.app_role[]) and exists(select 1 from public.studio_staging_flags where simulations_enabled) then return new; end if;
 end if;
 if tg_op<>'INSERT' then raise exception 'Managed payment evidence is immutable'; end if;
 if w.state<>'open' or new.status<>'succeeded' then raise exception 'Verified provider payment required'; end if;
 select o.slug into slug from public.organizations o where o.id=new.organization_id;
 if new.method in ('card','link','apple_pay','google_pay') and new.stripe_payment_intent_id is not null then return new; end if;
 if new.method='zelle_verified' and new.external_reference is not null then return new; end if;
 if new.method='pixieset_verified' and w.route='pixieset' and slug='ec-creative-studios' and new.external_reference is not null then return new; end if;
 raise exception 'Verified provider payment required';
end;$$;

-- Portal confirmation uploads stay private and contact-scoped.
create policy files_portal_insert on public.files for insert to authenticated
with check (
  contact_id is not null
  and visibility = 'private'
  and category = 'zelle_confirmation'
  and upload_status = 'pending'
  and public.is_portal_contact(organization_id, contact_id)
);
create policy files_portal_update on public.files for update to authenticated
using (public.is_portal_contact(organization_id, contact_id) and category='zelle_confirmation')
with check (public.is_portal_contact(organization_id, contact_id) and category='zelle_confirmation');
create policy storage_portal_zelle_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'crm-private'
  and (storage.foldername(name))[2] = 'zelle'
  and public.is_portal_contact(((storage.foldername(name))[1])::uuid, ((storage.foldername(name))[3])::uuid)
);
create policy storage_portal_zelle_select on storage.objects for select to authenticated
using (
  bucket_id = 'crm-private'
  and (storage.foldername(name))[2] = 'zelle'
  and (
    public.is_portal_contact(((storage.foldername(name))[1])::uuid, ((storage.foldername(name))[3])::uuid)
    or public.has_org_role(((storage.foldername(name))[1])::uuid, array['owner','admin']::public.app_role[])
  )
);

revoke all on function studio_document_private.payable_cents(public.invoices, bigint, text) from public, anon, authenticated;
revoke all on function studio_document_private.pixieset_blocks_collection(uuid) from public, anon, authenticated;
revoke all on function studio_document_private.active_reservation(uuid) from public, anon, authenticated;
revoke all on function studio_document_private.reserve_invoice_payment(uuid, text, text) from public, anon;
grant execute on function studio_document_private.reserve_invoice_payment(uuid, text, text) to authenticated;
revoke all on function studio_document_private.attach_checkout_session(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function studio_document_private.attach_checkout_session(uuid, text, text, timestamptz) to service_role;
revoke all on function studio_document_private.close_reservation(uuid, text, text) from public, anon, authenticated;
revoke all on function studio_document_private.expire_stripe_reservation(text) from public, anon, authenticated;
grant execute on function studio_document_private.expire_stripe_reservation(text) to service_role;
revoke all on function studio_document_private.release_zelle_reservation(uuid) from public, anon;
grant execute on function studio_document_private.release_zelle_reservation(uuid) to authenticated;
revoke all on function studio_document_private.verify_pixieset_collection(uuid, bigint, boolean) from public, anon;
grant execute on function studio_document_private.verify_pixieset_collection(uuid, bigint, boolean) to authenticated;
revoke all on function studio_document_private.verify_zelle_payment(uuid, uuid, text, bigint, uuid, uuid) from public, anon;
grant execute on function studio_document_private.verify_zelle_payment(uuid, uuid, text, bigint, uuid, uuid) to authenticated;
revoke all on function studio_document_private.reject_zelle_payment(uuid, uuid, text, uuid, uuid) from public, anon;
grant execute on function studio_document_private.reject_zelle_payment(uuid, uuid, text, uuid, uuid) to authenticated;
revoke all on function studio_document_private.update_builder_quote(uuid, text, jsonb, integer, uuid) from public, anon;
grant execute on function studio_document_private.update_builder_quote(uuid, text, jsonb, integer, uuid) to authenticated;
revoke all on function studio_document_private.simulate_staging_payment_event(uuid, text, bigint) from public, anon;
grant execute on function studio_document_private.simulate_staging_payment_event(uuid, text, bigint) to authenticated;
revoke all on function studio_document_private.advance_opportunity_stage(uuid, uuid, text) from public, anon, authenticated;
revoke all on function studio_document_private.record_stripe_dispute(uuid, text, text, text, numeric) from public, anon, authenticated;
grant execute on function studio_document_private.record_stripe_dispute(uuid, text, text, text, numeric) to service_role;

revoke all on function public.studio_reserve_invoice_payment(uuid, text, text) from public, anon;
grant execute on function public.studio_reserve_invoice_payment(uuid, text, text) to authenticated;
revoke all on function public.studio_attach_checkout_session(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.studio_attach_checkout_session(uuid, text, text, timestamptz) to service_role;
revoke all on function public.studio_expire_stripe_reservation(text) from public, anon, authenticated;
grant execute on function public.studio_expire_stripe_reservation(text) to service_role;
revoke all on function public.studio_release_zelle_reservation(uuid) from public, anon;
grant execute on function public.studio_release_zelle_reservation(uuid) to authenticated;
revoke all on function public.studio_verify_pixieset_collection(uuid, bigint, boolean) from public, anon;
grant execute on function public.studio_verify_pixieset_collection(uuid, bigint, boolean) to authenticated;
revoke all on function public.studio_verify_zelle_payment(uuid, uuid, text, bigint, uuid, uuid) from public, anon;
grant execute on function public.studio_verify_zelle_payment(uuid, uuid, text, bigint, uuid, uuid) to authenticated;
revoke all on function public.studio_reject_zelle_payment(uuid, uuid, text, uuid, uuid) from public, anon;
grant execute on function public.studio_reject_zelle_payment(uuid, uuid, text, uuid, uuid) to authenticated;
revoke all on function public.studio_update_builder_quote(uuid, text, jsonb, integer, uuid) from public, anon;
grant execute on function public.studio_update_builder_quote(uuid, text, jsonb, integer, uuid) to authenticated;
revoke all on function public.studio_simulate_staging_payment_event(uuid, text, bigint) from public, anon;
grant execute on function public.studio_simulate_staging_payment_event(uuid, text, bigint) to authenticated;
revoke all on function public.studio_record_stripe_dispute(uuid, text, text, text, numeric) from public, anon, authenticated;
grant execute on function public.studio_record_stripe_dispute(uuid, text, text, text, numeric) to service_role;
grant execute on function public.staff_send_proposal(uuid) to authenticated;

grant usage on schema studio_document_private to authenticated, service_role;
