-- Unified Studio OS payment ledger. Staging-first. Do not apply to production
-- until a separately approved rollout. Studio OS remains the invoice authority.

alter table public.payments
  add column if not exists purpose text check (purpose is null or purpose in ('deposit','remaining','full')),
  add column if not exists receipt_number text,
  add column if not exists dispute_status text,
  add column if not exists wallet_type text;

create unique index if not exists payments_receipt_number_unique
  on public.payments(organization_id, receipt_number)
  where receipt_number is not null;

alter table public.refunds
  add column if not exists organization_id uuid references public.organizations(id);

create table if not exists public.studio_payment_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  zelle_recipient_name text,
  zelle_recipient_handle text,
  zelle_instructions text,
  zelle_verified boolean not null default false,
  zelle_verified_at timestamptz,
  zelle_verified_by uuid references auth.users(id),
  stripe_enabled boolean not null default true,
  zelle_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  check (zelle_recipient_name is null or char_length(zelle_recipient_name) between 1 and 120),
  check (zelle_recipient_handle is null or char_length(zelle_recipient_handle) between 3 and 120),
  check (zelle_instructions is null or char_length(zelle_instructions) <= 1000)
);

create table if not exists public.studio_zelle_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  contact_id uuid not null references public.contacts(id) on delete restrict,
  request_id uuid not null,
  purpose text not null check (purpose in ('deposit','remaining','full')),
  amount_cents bigint not null check (amount_cents > 0),
  invoice_reference text not null,
  confirmation_note text,
  confirmation_file_id uuid references public.files(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','verified','rejected')),
  reported_by uuid references auth.users(id),
  verified_by uuid references auth.users(id),
  bank_reference text,
  payment_id uuid references public.payments(id),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (organization_id, request_id)
);
create unique index if not exists studio_zelle_pending_invoice
  on public.studio_zelle_reports(invoice_id)
  where status = 'pending';
create unique index if not exists studio_zelle_bank_reference_unique
  on public.studio_zelle_reports(organization_id, bank_reference)
  where bank_reference is not null;

create table if not exists public.studio_checkout_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  purpose text not null check (purpose in ('deposit','remaining','full')),
  amount_cents bigint not null check (amount_cents > 0),
  stripe_session_id text not null unique,
  status text not null default 'open' check (status in ('open','complete','expired','failed')),
  created_at timestamptz not null default now(),
  unique (invoice_id, purpose, stripe_session_id)
);
create unique index if not exists studio_checkout_open_purpose
  on public.studio_checkout_sessions(invoice_id, purpose)
  where status = 'open';

alter table public.studio_payment_settings enable row level security;
alter table public.studio_zelle_reports enable row level security;
alter table public.studio_checkout_sessions enable row level security;
revoke all on public.studio_payment_settings, public.studio_zelle_reports, public.studio_checkout_sessions from public, anon, authenticated;
grant select on public.studio_payment_settings, public.studio_zelle_reports to authenticated;

create policy studio_payment_settings_staff_read on public.studio_payment_settings
  for select to authenticated using (public.has_org_role(organization_id, array['owner','admin']::public.app_role[]));
create policy studio_payment_settings_portal_read on public.studio_payment_settings
  for select to authenticated using (public.is_portal_org(organization_id) and zelle_verified and zelle_enabled);
create policy studio_zelle_reports_staff_read on public.studio_zelle_reports
  for select to authenticated using (public.has_org_role(organization_id, array['owner','admin']::public.app_role[]));
create policy studio_zelle_reports_portal_read on public.studio_zelle_reports
  for select to authenticated using (public.is_portal_contact(organization_id, contact_id));
create policy studio_workflow_portal_read on public.studio_invoice_workflows
  for select to authenticated using (
    exists(select 1 from public.invoices i where i.id=invoice_id and public.is_portal_contact(i.organization_id, i.contact_id) and i.status <> 'draft')
  );

create or replace function studio_document_private.payment_guard()
returns trigger language plpgsql security definer set search_path='' as $$
declare w public.studio_invoice_workflows%rowtype; target uuid; slug text;
begin
 if tg_op='UPDATE' and new.invoice_id<>old.invoice_id then raise exception 'Payment cannot be reassigned'; end if;
 target:=case when tg_op='DELETE' then old.invoice_id else new.invoice_id end;
 perform 1 from public.invoices where id=target for update;
 select * into w from public.studio_invoice_workflows where invoice_id=target;
 if not found then if tg_op='DELETE' then return old; end if; return new; end if;
 if tg_op='UPDATE' and auth.role()='service_role' and old.stripe_payment_intent_id is not null and (to_jsonb(new)-'status'-'dispute_status'-'updated_at')=(to_jsonb(old)-'status'-'dispute_status'-'updated_at') and new.status in ('succeeded','refunded','partially_refunded') then return new; end if;
 if tg_op<>'INSERT' then raise exception 'Managed payment evidence is immutable'; end if;
 if w.state<>'open' or new.status<>'succeeded' then raise exception 'Verified provider payment required'; end if;
 select o.slug into slug from public.organizations o where o.id=new.organization_id;
 if new.method in ('card','link','apple_pay','google_pay') and new.stripe_payment_intent_id is not null then return new; end if;
 if new.method='zelle_verified' and new.external_reference is not null then return new; end if;
 if new.method='pixieset_verified' and w.route='pixieset' and slug='ec-creative-studios' and new.external_reference is not null then return new; end if;
 raise exception 'Verified provider payment required';
end;$$;

create or replace function studio_document_private.next_receipt_number(org_id uuid, invoice_number text)
returns text language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 select count(*)+1 into n from public.payments where organization_id=org_id and receipt_number like 'RCPT-'||invoice_number||'-%';
 return 'RCPT-'||invoice_number||'-'||lpad(n::text,3,'0');
end;$$;

create or replace function studio_document_private.apply_invoice_payment(
  target_invoice public.invoices,
  amount_received numeric,
  paid_timestamp timestamptz
) returns void language plpgsql security definer set search_path='' as $$
declare new_paid numeric;
begin
 new_paid := target_invoice.amount_paid + amount_received;
 if new_paid > target_invoice.total then raise exception 'payment exceeds invoice balance'; end if;
 update public.invoices set amount_paid=new_paid,
   status=case when new_paid=total then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end,
   paid_at=case when new_paid=total then coalesce(paid_timestamp, now()) else paid_at end
 where id=target_invoice.id;
 update public.contacts set lifetime_value=lifetime_value+amount_received where id=target_invoice.contact_id;
end;$$;

create or replace function public.record_verified_stripe_payment(
  org_id uuid,
  target_invoice_id uuid,
  payment_intent_id text,
  charge_id text,
  amount_received numeric,
  currency_code text,
  paid_timestamp timestamptz
) returns uuid
language plpgsql security definer set search_path='' as $$
begin
  return studio_document_private.record_verified_stripe_payment(
    org_id, target_invoice_id, payment_intent_id, charge_id, amount_received, currency_code, paid_timestamp, 'card', 'remaining'
  );
end;$$;

create or replace function studio_document_private.record_verified_stripe_payment(
  org_id uuid,
  target_invoice_id uuid,
  payment_intent_id text,
  charge_id text,
  amount_received numeric,
  currency_code text,
  paid_timestamp timestamptz,
  method_name text,
  payment_purpose text
) returns uuid
language plpgsql security definer set search_path='' as $$
declare target_invoice public.invoices%rowtype; created_payment_id uuid; receipt text;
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
  return created_payment_id;
end;$$;

create or replace function public.studio_record_stripe_payment(
  org_id uuid, target_invoice_id uuid, payment_intent_id text, charge_id text,
  amount_received numeric, currency_code text, paid_timestamp timestamptz,
  method_name text default 'card', payment_purpose text default 'remaining'
) returns uuid language sql security definer set search_path='' as $$
  select studio_document_private.record_verified_stripe_payment(org_id, target_invoice_id, payment_intent_id, charge_id, amount_received, currency_code, paid_timestamp, method_name, payment_purpose);
$$;

create or replace function studio_document_private.record_stripe_payment_failure(
  org_id uuid, target_invoice_id uuid, payment_intent_id text, failure_message text
) returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service role required'; end if;
  insert into public.activity_logs(organization_id, entity_type, entity_id, action, summary, metadata)
  values (org_id, 'invoice', target_invoice_id, 'payment.failed', 'Stripe payment failed', jsonb_build_object('paymentIntentId', payment_intent_id, 'message', left(coalesce(failure_message,''), 500)));
  update public.studio_checkout_sessions set status='failed' where invoice_id=target_invoice_id and status='open';
end;$$;

create or replace function public.studio_record_stripe_payment_failure(
  org_id uuid, target_invoice_id uuid, payment_intent_id text, failure_message text
) returns void language sql security definer set search_path='' as $$
  select studio_document_private.record_stripe_payment_failure(org_id, target_invoice_id, payment_intent_id, failure_message);
$$;

create or replace function studio_document_private.record_verified_stripe_refund(
  org_id uuid, payment_intent_id text, refund_id text, amount_refunded numeric, refund_status text
) returns uuid language plpgsql security definer set search_path='' as $$
declare p public.payments%rowtype; i public.invoices%rowtype; refund_row uuid; new_paid numeric;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service role required'; end if;
  select * into p from public.payments where organization_id=org_id and stripe_payment_intent_id=payment_intent_id for update;
  if not found then raise exception 'payment not found'; end if;
  select id into refund_row from public.refunds where stripe_refund_id=refund_id;
  if refund_row is not null then return refund_row; end if;
  if amount_refunded <= 0 or amount_refunded > p.amount then raise exception 'invalid refund amount'; end if;
  insert into public.refunds(organization_id, payment_id, amount, stripe_refund_id, status, processed_at)
  values (org_id, p.id, amount_refunded, refund_id, coalesce(refund_status,'succeeded'), now())
  returning id into refund_row;
  if coalesce(refund_status,'succeeded') = 'succeeded' then
    update public.payments set status=case when amount_refunded=p.amount then 'refunded'::public.payment_status else 'partially_refunded'::public.payment_status end where id=p.id;
    select * into i from public.invoices where id=p.invoice_id for update;
    new_paid := greatest(i.amount_paid - amount_refunded, 0);
    update public.invoices set amount_paid=new_paid,
      status=case when new_paid=0 then 'open'::public.invoice_status when new_paid=total then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end,
      paid_at=case when new_paid=total then paid_at else null end
    where id=i.id;
    update public.contacts set lifetime_value=greatest(lifetime_value-amount_refunded,0) where id=p.contact_id;
  end if;
  insert into public.activity_logs(organization_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (org_id, p.contact_id, 'refund', refund_row, 'payment.refunded', 'Stripe refund recorded', jsonb_build_object('amount', amount_refunded, 'refundId', refund_id));
  return refund_row;
end;$$;

create or replace function public.studio_record_stripe_refund(
  org_id uuid, payment_intent_id text, refund_id text, amount_refunded numeric, refund_status text
) returns uuid language sql security definer set search_path='' as $$
  select studio_document_private.record_verified_stripe_refund(org_id, payment_intent_id, refund_id, amount_refunded, refund_status);
$$;

create or replace function studio_document_private.record_stripe_dispute(
  org_id uuid, payment_intent_id text, dispute_id text, dispute_status text
) returns void language plpgsql security definer set search_path='' as $$
declare p public.payments%rowtype;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service role required'; end if;
  select * into p from public.payments where organization_id=org_id and stripe_payment_intent_id=payment_intent_id for update;
  if not found then raise exception 'payment not found'; end if;
  update public.payments set dispute_status=$4 where id=p.id;
  insert into public.activity_logs(organization_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (org_id, p.contact_id, 'payment', p.id, 'payment.disputed', 'Stripe dispute updated', jsonb_build_object('disputeId', dispute_id, 'status', dispute_status));
end;$$;

create or replace function public.studio_record_stripe_dispute(
  org_id uuid, payment_intent_id text, dispute_id text, dispute_status text
) returns void language sql security definer set search_path='' as $$
  select studio_document_private.record_stripe_dispute(org_id, payment_intent_id, dispute_id, dispute_status);
$$;

create or replace function studio_document_private.save_zelle_settings(
  org_id uuid, recipient_name text, recipient_handle text, instructions text, mark_verified boolean
) returns public.studio_payment_settings language plpgsql security definer set search_path='' as $$
declare saved public.studio_payment_settings%rowtype;
begin
  if auth.uid() is null or not public.has_org_role(org_id, array['owner','admin']::public.app_role[]) then raise exception 'Owner or admin access required'; end if;
  if recipient_name is null or length(trim(recipient_name)) not between 1 and 120 then raise exception 'Verified Zelle recipient name required'; end if;
  if recipient_handle is null or length(trim(recipient_handle)) not between 3 and 120 then raise exception 'Verified Zelle recipient required'; end if;
  insert into public.studio_payment_settings(organization_id, zelle_recipient_name, zelle_recipient_handle, zelle_instructions, zelle_verified, zelle_verified_at, zelle_verified_by, zelle_enabled, stripe_enabled)
  values (org_id, trim(recipient_name), trim(recipient_handle), nullif(trim(coalesce(instructions,'')), ''), coalesce(mark_verified,false), case when mark_verified then now() end, case when mark_verified then auth.uid() end, coalesce(mark_verified,false), true)
  on conflict (organization_id) do update set
    zelle_recipient_name=excluded.zelle_recipient_name,
    zelle_recipient_handle=excluded.zelle_recipient_handle,
    zelle_instructions=excluded.zelle_instructions,
    zelle_verified=excluded.zelle_verified,
    zelle_verified_at=excluded.zelle_verified_at,
    zelle_verified_by=excluded.zelle_verified_by,
    zelle_enabled=excluded.zelle_enabled,
    updated_at=now()
  returning * into saved;
  insert into public.activity_logs(organization_id, actor_user_id, entity_type, entity_id, action, summary)
  values (org_id, auth.uid(), 'organization', org_id, 'payment.zelle_settings', 'Zelle recipient updated');
  return saved;
end;$$;

create or replace function public.studio_save_zelle_settings(
  org_id uuid, recipient_name text, recipient_handle text, instructions text, mark_verified boolean
) returns public.studio_payment_settings language sql security invoker set search_path='' as $$
  select studio_document_private.save_zelle_settings(org_id, recipient_name, recipient_handle, instructions, mark_verified);
$$;

create or replace function studio_document_private.report_zelle_payment(
  target_invoice_id uuid, request_id uuid, payment_purpose text, confirmation_note text, confirmation_file uuid
) returns public.studio_zelle_reports language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; w public.studio_invoice_workflows%rowtype; settings public.studio_payment_settings%rowtype; existing public.studio_zelle_reports%rowtype; report public.studio_zelle_reports%rowtype; amount bigint; deposit bigint;
begin
  if auth.uid() is null or request_id is null or payment_purpose not in ('deposit','remaining','full') then raise exception 'Invalid Zelle report'; end if;
  select * into i from public.invoices where id=target_invoice_id and deleted_at is null for update;
  if not found or not public.is_portal_contact(i.organization_id, i.contact_id) then raise exception 'Invoice not found'; end if;
  select * into existing from public.studio_zelle_reports r where r.organization_id=i.organization_id and r.request_id=$2;
  if found then
    if existing.invoice_id<>i.id or existing.contact_id<>i.contact_id or existing.purpose<>payment_purpose then raise exception 'Conflicting Zelle request'; end if;
    return existing;
  end if;
  select * into w from public.studio_invoice_workflows where invoice_id=i.id;
  if found and w.state<>'open' then raise exception 'Invoice is not open for payment'; end if;
  if i.status not in ('open','partially_paid','past_due') or i.balance_due<=0 then raise exception 'Invoice is not payable'; end if;
  select * into settings from public.studio_payment_settings where organization_id=i.organization_id;
  if not found or not settings.zelle_enabled or not settings.zelle_verified then raise exception 'Zelle is not configured for this studio'; end if;
  if exists(select 1 from public.studio_zelle_reports where invoice_id=i.id and status='pending') then raise exception 'A Zelle payment is already awaiting verification'; end if;
  select coalesce((w.snapshot->>'depositCents')::bigint,0) into deposit;
  if payment_purpose='deposit' then
    if i.amount_paid<>0 or deposit<=0 then raise exception 'Deposit is not available'; end if;
    amount := least(deposit, (i.balance_due*100)::bigint);
  elsif payment_purpose='full' and i.amount_paid=0 then amount := (i.total*100)::bigint;
  else amount := (i.balance_due*100)::bigint;
  end if;
  insert into public.studio_zelle_reports(organization_id, invoice_id, contact_id, request_id, purpose, amount_cents, invoice_reference, confirmation_note, confirmation_file_id, reported_by)
  values (i.organization_id, i.id, i.contact_id, request_id, payment_purpose, amount, i.number, nullif(trim(coalesce(confirmation_note,'')), ''), confirmation_file, auth.uid())
  returning * into report;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (i.organization_id, auth.uid(), i.contact_id, 'zelle_report', report.id, 'payment.zelle_reported', 'Client reported a Zelle payment; awaiting bank verification', jsonb_build_object('amountCents', amount, 'purpose', payment_purpose));
  return report;
end;$$;

create or replace function public.studio_report_zelle_payment(
  target_invoice_id uuid, request_id uuid, payment_purpose text, confirmation_note text default null, confirmation_file uuid default null
) returns public.studio_zelle_reports language sql security invoker set search_path='' as $$
  select studio_document_private.report_zelle_payment(target_invoice_id, request_id, payment_purpose, confirmation_note, confirmation_file);
$$;

create or replace function studio_document_private.verify_zelle_payment(
  report_id uuid, request_id uuid, bank_reference text, confirmed_amount_cents bigint
) returns public.studio_zelle_reports language plpgsql security definer set search_path='' as $$
declare report public.studio_zelle_reports%rowtype; i public.invoices%rowtype; recorded_payment uuid; receipt text; role_name text;
begin
  if auth.uid() is null or request_id is null then raise exception 'Authentication required'; end if;
  select * into report from public.studio_zelle_reports where id=report_id for update;
  if not found or not public.has_org_role(report.organization_id, array['owner','admin']::public.app_role[]) then raise exception 'Owner or admin verification required'; end if;
  if report.status='verified' then return report; end if;
  if report.status<>'pending' then raise exception 'Zelle report is not pending'; end if;
  if bank_reference is null or bank_reference !~ '^DEMO-[A-Z0-9-]{1,80}$' then raise exception 'Test mode requires a DEMO- bank reference'; end if;
  if confirmed_amount_cents is distinct from report.amount_cents then raise exception 'Verified amount must match the reported invoice amount'; end if;
  select * into i from public.invoices where id=report.invoice_id for update;
  if i.balance_due < report.amount_cents::numeric/100 then raise exception 'payment exceeds invoice balance'; end if;
  receipt := studio_document_private.next_receipt_number(i.organization_id, i.number);
  insert into public.payments(organization_id, invoice_id, contact_id, amount, currency, status, method, external_reference, recorded_by, received_at, purpose, receipt_number)
  values (i.organization_id, i.id, i.contact_id, report.amount_cents::numeric/100, i.currency, 'succeeded', 'zelle_verified', bank_reference, auth.uid(), now(), report.purpose, receipt)
  returning id into recorded_payment;
  perform studio_document_private.apply_invoice_payment(i, report.amount_cents::numeric/100, now());
  update public.studio_zelle_reports set status='verified', verified_by=auth.uid(), bank_reference=$3, payment_id=recorded_payment, decided_at=now() where id=report.id returning * into report;
  select role::text into role_name from public.organization_members where organization_id=i.organization_id and user_id=auth.uid() and status='active';
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (i.organization_id, auth.uid(), i.contact_id, 'payment', recorded_payment, 'payment.zelle_verified', 'Owner verified Zelle payment against the bank transaction', jsonb_build_object('bankReference', bank_reference, 'role', role_name, 'receipt', receipt));
  return report;
end;$$;

create or replace function public.studio_verify_zelle_payment(
  report_id uuid, request_id uuid, bank_reference text, confirmed_amount_cents bigint
) returns public.studio_zelle_reports language sql security invoker set search_path='' as $$
  select studio_document_private.verify_zelle_payment(report_id, request_id, bank_reference, confirmed_amount_cents);
$$;

create or replace function studio_document_private.reject_zelle_payment(report_id uuid, request_id uuid, reason text)
returns public.studio_zelle_reports language plpgsql security definer set search_path='' as $$
declare report public.studio_zelle_reports%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into report from public.studio_zelle_reports where id=report_id for update;
  if not found or not public.has_org_role(report.organization_id, array['owner','admin']::public.app_role[]) then raise exception 'Owner or admin verification required'; end if;
  if report.status='rejected' then return report; end if;
  if report.status<>'pending' then raise exception 'Zelle report is not pending'; end if;
  update public.studio_zelle_reports set status='rejected', verified_by=auth.uid(), decided_at=now(), confirmation_note=concat_ws(' · ', confirmation_note, nullif(trim(coalesce(reason,'')), '')) where id=report.id returning * into report;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary)
  values (report.organization_id, auth.uid(), report.contact_id, 'zelle_report', report.id, 'payment.zelle_rejected', 'Owner rejected a reported Zelle payment');
  return report;
end;$$;

create or replace function public.studio_reject_zelle_payment(report_id uuid, request_id uuid, reason text default null)
returns public.studio_zelle_reports language sql security invoker set search_path='' as $$
  select studio_document_private.reject_zelle_payment(report_id, request_id, reason);
$$;

create or replace function public.studio_record_pixieset_payment(org_id uuid,target_invoice_id uuid,external_invoice text,receipt_reference text,amount_cents bigint,currency_code text,received_at timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; w public.studio_invoice_workflows%rowtype; p public.payments%rowtype; payment_id uuid; slug text; receipt text;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Verified service required'; end if;
 if receipt_reference is null or length(trim(receipt_reference)) not between 1 and 160 or amount_cents is null or amount_cents<=0 or received_at is null then raise exception 'Invalid receipt'; end if;
 select * into i from public.invoices where id=target_invoice_id and organization_id=org_id and deleted_at is null for update;
 if not found then raise exception 'Invoice not found'; end if;
 select o.slug into slug from public.organizations o where o.id=org_id;
 if slug is distinct from 'ec-creative-studios' then raise exception 'Pixieset collection is limited to EC Creative Studios'; end if;
 select * into w from public.studio_invoice_workflows where invoice_id=i.id and organization_id=org_id;
 if not found or w.route<>'pixieset' or w.state<>'open' or w.external_reference is distinct from external_invoice or trim(i.currency) is distinct from upper(currency_code) then raise exception 'Payment does not match verified Pixieset invoice'; end if;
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

revoke all on function public.record_verified_stripe_payment(uuid, uuid, text, text, numeric, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_verified_stripe_payment(uuid, uuid, text, text, numeric, text, timestamptz) to service_role;
revoke all on function public.studio_record_stripe_payment(uuid, uuid, text, text, numeric, text, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.studio_record_stripe_payment(uuid, uuid, text, text, numeric, text, timestamptz, text, text) to service_role;
revoke all on function public.studio_record_stripe_payment_failure(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.studio_record_stripe_payment_failure(uuid, uuid, text, text) to service_role;
revoke all on function public.studio_record_stripe_refund(uuid, text, text, numeric, text) from public, anon, authenticated;
grant execute on function public.studio_record_stripe_refund(uuid, text, text, numeric, text) to service_role;
revoke all on function public.studio_record_stripe_dispute(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.studio_record_stripe_dispute(uuid, text, text, text) to service_role;
revoke all on function public.studio_record_pixieset_payment(uuid,uuid,text,text,bigint,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.studio_record_pixieset_payment(uuid,uuid,text,text,bigint,text,timestamptz) to service_role;

revoke all on function studio_document_private.record_verified_stripe_payment(uuid, uuid, text, text, numeric, text, timestamptz, text, text) from public, anon, authenticated;
grant execute on function studio_document_private.record_verified_stripe_payment(uuid, uuid, text, text, numeric, text, timestamptz, text, text) to service_role;
revoke all on function studio_document_private.record_stripe_payment_failure(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function studio_document_private.record_stripe_payment_failure(uuid, uuid, text, text) to service_role;
revoke all on function studio_document_private.record_verified_stripe_refund(uuid, text, text, numeric, text) from public, anon, authenticated;
grant execute on function studio_document_private.record_verified_stripe_refund(uuid, text, text, numeric, text) to service_role;
revoke all on function studio_document_private.record_stripe_dispute(uuid, text, text, text) from public, anon, authenticated;
grant execute on function studio_document_private.record_stripe_dispute(uuid, text, text, text) to service_role;
revoke all on function studio_document_private.save_zelle_settings(uuid, text, text, text, boolean) from public, anon;
grant execute on function studio_document_private.save_zelle_settings(uuid, text, text, text, boolean) to authenticated;
revoke all on function studio_document_private.report_zelle_payment(uuid, uuid, text, text, uuid) from public, anon;
grant execute on function studio_document_private.report_zelle_payment(uuid, uuid, text, text, uuid) to authenticated;
revoke all on function studio_document_private.verify_zelle_payment(uuid, uuid, text, bigint) from public, anon;
grant execute on function studio_document_private.verify_zelle_payment(uuid, uuid, text, bigint) to authenticated;
revoke all on function studio_document_private.reject_zelle_payment(uuid, uuid, text) from public, anon;
grant execute on function studio_document_private.reject_zelle_payment(uuid, uuid, text) to authenticated;
revoke all on function studio_document_private.next_receipt_number(uuid, text) from public, anon, authenticated;
revoke all on function studio_document_private.apply_invoice_payment(public.invoices, numeric, timestamptz) from public, anon, authenticated;

grant execute on function public.studio_save_zelle_settings(uuid, text, text, text, boolean) to authenticated;
grant execute on function public.studio_report_zelle_payment(uuid, uuid, text, text, uuid) to authenticated;
grant execute on function public.studio_verify_zelle_payment(uuid, uuid, text, bigint) to authenticated;
grant execute on function public.studio_reject_zelle_payment(uuid, uuid, text) to authenticated;

grant usage on schema studio_document_private to authenticated, service_role;

drop trigger if exists studio_test_zelle_reference on public.payments;
create trigger studio_test_zelle_reference before insert on public.payments for each row when (new.method='zelle_verified') execute function studio_document_private.test_reference_guard();
