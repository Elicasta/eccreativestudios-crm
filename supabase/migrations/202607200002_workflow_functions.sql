-- Transactional entry points for public intake, verified payments, and workers.

create or replace function public.submit_public_inquiry(
  org_slug text,
  inquiry_form_slug text,
  submission_key text,
  payload jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  org public.organizations%rowtype;
  inquiry_form public.forms%rowtype;
  default_pipeline public.pipelines%rowtype;
  first_stage public.pipeline_stages%rowtype;
  source_id uuid;
  contact_id uuid;
  submission_id uuid;
  opportunity_id uuid;
  normalized_email text := lower(trim(payload ->> 'email'));
  display_first_name text := trim(coalesce(payload ->> 'firstName', payload ->> 'name', ''));
begin
  if submission_key is null or length(submission_key) < 12 then raise exception 'invalid submission key'; end if;
  if normalized_email = '' or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then raise exception 'invalid email'; end if;
  if display_first_name = '' then raise exception 'name is required'; end if;

  select * into org from public.organizations where slug = org_slug and deleted_at is null;
  if not found then raise exception 'organization not found'; end if;
  select * into inquiry_form from public.forms where organization_id = org.id and slug = inquiry_form_slug and status = 'published';
  if not found then raise exception 'form not found'; end if;

  select id into submission_id from public.form_submissions where organization_id = org.id and idempotency_key = submission_key;
  if submission_id is not null then
    select contact_id into contact_id from public.form_submissions where id = submission_id;
    return jsonb_build_object('submissionId', submission_id, 'contactId', contact_id, 'duplicate', true);
  end if;

  select id into contact_id from public.contacts where organization_id = org.id and lower(email) = normalized_email and deleted_at is null limit 1;
  if contact_id is null then
    insert into public.contacts(organization_id, kind, first_name, last_name, email, phone, preferences, next_follow_up_at)
    values (org.id, 'lead', display_first_name, nullif(trim(payload ->> 'lastName'), ''), normalized_email, nullif(trim(payload ->> 'phone'), ''),
      jsonb_build_object('inquiry', payload - array['email','firstName','lastName','name','phone']), now() + interval '1 day')
    on conflict do nothing returning id into contact_id;
    if contact_id is null then select id into contact_id from public.contacts where organization_id = org.id and lower(email) = normalized_email and deleted_at is null limit 1; end if;
  else
    update public.contacts set phone = coalesce(nullif(trim(payload ->> 'phone'), ''), phone), next_follow_up_at = least(coalesce(next_follow_up_at, now() + interval '1 day'), now() + interval '1 day') where id = contact_id;
  end if;

  select id into source_id from public.lead_sources where organization_id = org.id and slug = coalesce(nullif(payload ->> 'source', ''), 'website') limit 1;
  if source_id is not null then update public.contacts set lead_source_id = coalesce(lead_source_id, source_id) where id = contact_id; end if;

  insert into public.form_submissions(organization_id, form_id, contact_id, status, values, idempotency_key, submitted_at)
  values (org.id, inquiry_form.id, contact_id, 'submitted', payload, submission_key, now()) returning id into submission_id;

  select * into default_pipeline from public.pipelines where organization_id = org.id and is_default limit 1;
  select * into first_stage from public.pipeline_stages where pipeline_id = default_pipeline.id order by position limit 1;
  if default_pipeline.id is not null and first_stage.id is not null then
    insert into public.opportunities(organization_id, contact_id, pipeline_id, stage_id, title, service_interest, value, probability, source_payload)
    values (org.id, contact_id, default_pipeline.id, first_stage.id,
      concat(display_first_name, ' · ', coalesce(nullif(payload ->> 'service', ''), 'New inquiry')),
      nullif(payload ->> 'service', ''), coalesce(nullif(payload ->> 'estimatedValue', '')::numeric, 0), first_stage.probability,
      jsonb_build_object('formSubmissionId', submission_id)) returning id into opportunity_id;
  end if;

  insert into public.activity_logs(organization_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (org.id, contact_id, 'form_submission', submission_id, 'inquiry.received', 'New inquiry received', jsonb_build_object('form', inquiry_form.slug));
  insert into public.notifications(organization_id, user_id, type, title, body, action_url)
  select org.id, m.user_id, 'new_inquiry', 'New inquiry', concat(display_first_name, ' submitted ', inquiry_form.name), concat('/contacts/', contact_id)
  from public.organization_members m where m.organization_id = org.id and m.status = 'active' and m.role in ('owner','admin','manager');
  insert into public.automation_runs(organization_id, automation_id, entity_type, entity_id, deduplication_key)
  select org.id, a.id, 'contact', contact_id, concat('inquiry:', submission_id, ':automation:', a.id)
  from public.automations a where a.organization_id = org.id and a.enabled and not a.test_mode and a.trigger_type = 'inquiry.received'
  on conflict (organization_id, deduplication_key) do nothing;

  return jsonb_build_object('submissionId', submission_id, 'contactId', contact_id, 'opportunityId', opportunity_id, 'duplicate', false);
end;
$$;
grant execute on function public.submit_public_inquiry(text, text, text, jsonb) to anon, authenticated, service_role;

create or replace function public.record_verified_stripe_payment(
  org_id uuid,
  target_invoice_id uuid,
  payment_intent_id text,
  charge_id text,
  amount_received numeric,
  currency_code text,
  paid_timestamp timestamptz
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target_invoice public.invoices%rowtype; created_payment_id uuid; new_paid numeric;
begin
  if auth.role() <> 'service_role' then raise exception 'service role required'; end if;
  select * into target_invoice from public.invoices where id = target_invoice_id and organization_id = org_id and deleted_at is null for update;
  if not found then raise exception 'invoice not found'; end if;
  select id into created_payment_id from public.payments where stripe_payment_intent_id = payment_intent_id;
  if created_payment_id is not null then return created_payment_id; end if;
  if amount_received <= 0 or upper(currency_code) <> target_invoice.currency then raise exception 'invalid payment amount or currency'; end if;
  if amount_received > target_invoice.balance_due then raise exception 'payment exceeds invoice balance'; end if;

  insert into public.payments(organization_id, invoice_id, contact_id, amount, currency, status, method, stripe_payment_intent_id, stripe_charge_id, received_at)
  values (org_id, target_invoice_id, target_invoice.contact_id, amount_received, upper(currency_code), 'succeeded', 'card', payment_intent_id, charge_id, coalesce(paid_timestamp, now()))
  returning id into created_payment_id;
  new_paid := target_invoice.amount_paid + amount_received;
  update public.invoices set amount_paid = new_paid,
    status = case when new_paid = total then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end,
    paid_at = case when new_paid = total then coalesce(paid_timestamp, now()) else paid_at end
  where id = target_invoice_id;
  update public.contacts set lifetime_value = lifetime_value + amount_received where id = target_invoice.contact_id;
  insert into public.activity_logs(organization_id, contact_id, project_id, entity_type, entity_id, action, summary, metadata)
  values (org_id, target_invoice.contact_id, target_invoice.project_id, 'payment', created_payment_id, 'payment.succeeded', 'Stripe payment received', jsonb_build_object('amount', amount_received, 'currency', upper(currency_code)));
  insert into public.automation_runs(organization_id, automation_id, entity_type, entity_id, deduplication_key)
  select org_id, a.id, 'contact', target_invoice.contact_id, concat('payment:', created_payment_id, ':automation:', a.id)
  from public.automations a where a.organization_id = org_id and a.enabled and not a.test_mode and a.trigger_type = 'payment.received'
  on conflict (organization_id, deduplication_key) do nothing;
  return created_payment_id;
end;
$$;
revoke all on function public.record_verified_stripe_payment(uuid, uuid, text, text, numeric, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_verified_stripe_payment(uuid, uuid, text, text, numeric, text, timestamptz) to service_role;

create or replace function public.claim_automation_runs(worker_name text, batch_size integer default 20)
returns setof public.automation_runs language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() <> 'service_role' then raise exception 'service role required'; end if;
  return query
  with claimed as (
    select id from public.automation_runs
    where status in ('pending','retry') and run_after <= now() and (locked_at is null or locked_at < now() - interval '10 minutes')
    order by run_after for update skip locked limit least(greatest(batch_size, 1), 100)
  )
  update public.automation_runs r set status = 'running', locked_at = now(), locked_by = worker_name, attempts = attempts + 1
  from claimed where r.id = claimed.id returning r.*;
end;
$$;
revoke all on function public.claim_automation_runs(text, integer) from public, anon, authenticated;
grant execute on function public.claim_automation_runs(text, integer) to service_role;

create or replace function public.create_lead(
  org_id uuid, first_name text, last_name text, email text, phone text, service_interest text,
  estimated_value numeric default 0, source_slug text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare created_contact_id uuid; created_opportunity_id uuid; selected_pipeline_id uuid; selected_stage_id uuid; source_id uuid;
begin
  if not public.has_org_role(org_id, array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'permission denied'; end if;
  if trim(first_name) = '' or (email is not null and lower(trim(email)) !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$') then raise exception 'invalid lead'; end if;
  select id into source_id from public.lead_sources where organization_id = org_id and slug = source_slug limit 1;
  insert into public.contacts(organization_id, kind, first_name, last_name, email, phone, lead_source_id, owner_id, next_follow_up_at)
  values (org_id, 'lead', trim(first_name), nullif(trim(last_name), ''), nullif(lower(trim(email)), ''), nullif(trim(phone), ''), source_id, auth.uid(), now() + interval '1 day')
  returning id into created_contact_id;
  select id into selected_pipeline_id from public.pipelines where organization_id = org_id and is_default limit 1;
  select id into selected_stage_id from public.pipeline_stages where pipeline_id = selected_pipeline_id order by position limit 1;
  insert into public.opportunities(organization_id, contact_id, pipeline_id, stage_id, owner_id, title, service_interest, value)
  values (org_id, created_contact_id, selected_pipeline_id, selected_stage_id, auth.uid(), concat(trim(first_name), ' · ', coalesce(nullif(trim(service_interest), ''), 'New opportunity')), nullif(trim(service_interest), ''), coalesce(estimated_value, 0))
  returning id into created_opportunity_id;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary)
  values (org_id, auth.uid(), created_contact_id, 'contact', created_contact_id, 'lead.created', 'Lead added manually');
  return jsonb_build_object('contactId', created_contact_id, 'opportunityId', created_opportunity_id);
end;
$$;
grant execute on function public.create_lead(uuid, text, text, text, text, text, numeric, text) to authenticated;

create or replace function public.consume_rate_limit(rate_key text, allowed_requests integer, window_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare current_count integer; current_reset timestamptz;
begin
  if auth.role() <> 'service_role' then raise exception 'service role required'; end if;
  insert into public.api_rate_limits(bucket_key, request_count, resets_at)
  values (rate_key, 1, now() + make_interval(secs => window_seconds))
  on conflict (bucket_key) do update set
    request_count = case when public.api_rate_limits.resets_at <= now() then 1 else public.api_rate_limits.request_count + 1 end,
    resets_at = case when public.api_rate_limits.resets_at <= now() then now() + make_interval(secs => window_seconds) else public.api_rate_limits.resets_at end,
    updated_at = now()
  returning request_count, resets_at into current_count, current_reset;
  return current_count <= allowed_requests;
end;
$$;
revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

-- Make the storage path policy resilient to malformed object names.
drop policy if exists storage_org_select on storage.objects;
drop policy if exists storage_org_insert on storage.objects;
drop policy if exists storage_org_update on storage.objects;
drop policy if exists storage_org_delete on storage.objects;
create policy storage_org_select on storage.objects for select to authenticated using (
  bucket_id = 'crm-private' and case when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$' then public.has_org_role((storage.foldername(name))[1]::uuid, array['owner','admin','manager','staff']::public.app_role[]) else false end
);
create policy storage_org_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'crm-private' and case when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$' then public.has_org_role((storage.foldername(name))[1]::uuid, array['owner','admin','manager','staff']::public.app_role[]) else false end
);
create policy storage_org_update on storage.objects for update to authenticated using (
  bucket_id = 'crm-private' and case when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$' then public.has_org_role((storage.foldername(name))[1]::uuid, array['owner','admin','manager','staff']::public.app_role[]) else false end
);
create policy storage_org_delete on storage.objects for delete to authenticated using (
  bucket_id = 'crm-private' and case when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$' then public.has_org_role((storage.foldername(name))[1]::uuid, array['owner','admin']::public.app_role[]) else false end
);
