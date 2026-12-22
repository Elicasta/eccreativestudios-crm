-- Isolated staging synthetic fixtures only.
create or replace function studio_document_private.qa_is_synthetic_contact(org uuid, contact uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.contacts c where c.organization_id=org and c.id=contact and c.deleted_at is null and lower(split_part(coalesce(c.email,''),'@',2)) in ('example.com','example.invalid','example.test') and concat_ws(' ',c.first_name,c.last_name) ~* '(test|synthetic|demo|preview|qa)');
$$;
create or replace function studio_document_private.simulate_staging_payment_event(
  target_invoice_id uuid, event_kind text, amount_cents bigint
) returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; p public.payments%rowtype; intent text; receipt text;
begin
 if auth.uid() is null or not exists(select 1 from public.studio_staging_flags where simulations_enabled) then raise exception 'Staging simulations are disabled'; end if;
 select * into i from public.invoices where id=target_invoice_id and deleted_at is null for update;
 if not found or not public.has_org_role(i.organization_id, array['owner','admin']::public.app_role[]) then raise exception 'Owner or admin access required'; end if;
 if not studio_document_private.qa_is_synthetic_contact(i.organization_id,i.contact_id) then raise exception 'Synthetic contact required'; end if;
 if event_kind not in ('payment_succeeded','payment_failed','refund','dispute_lost','dispute_won') then raise exception 'Unknown simulation'; end if;
 if event_kind='payment_failed' then
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (i.organization_id, auth.uid(), i.contact_id, 'invoice', i.id, 'payment.failed', 'Staging simulated Stripe payment failure', jsonb_build_object('amountCents', amount_cents));
  return jsonb_build_object('ok', true, 'kind', event_kind);
 end if;
 if event_kind='payment_succeeded' then
  intent := 'pi_demo_'||replace(i.id::text,'-','');
  select * into p from public.payments where stripe_payment_intent_id=intent;
  if found then
    if p.amount*100 is distinct from amount_cents::numeric then raise exception 'Synthetic payment already recorded with a different amount'; end if;
    return jsonb_build_object('ok',true,'kind',event_kind,'paymentIntentId',intent);
  end if;
  if i.status not in ('open','partially_paid','past_due') or amount_cents is null or amount_cents<=0 or amount_cents>i.balance_due*100 then raise exception 'Invalid synthetic payable amount';end if;
  if exists(select 1 from public.studio_payment_reservations where invoice_id=i.id and status='active') or exists(select 1 from public.studio_zelle_reports where invoice_id=i.id and status='pending') or studio_document_private.pixieset_blocks_collection(i.id) then raise exception 'Competing collection active; use a synthetic internal invoice'; end if;
  receipt:=studio_document_private.next_receipt_number(i.organization_id,i.number);
  insert into public.payments(organization_id,invoice_id,contact_id,amount,currency,status,method,stripe_payment_intent_id,received_at,purpose,receipt_number,recorded_by)
  values(i.organization_id,i.id,i.contact_id,amount_cents::numeric/100,i.currency,'succeeded','card',intent,now(),'remaining',receipt,auth.uid()) returning * into p;
  perform studio_document_private.apply_invoice_payment(i,amount_cents::numeric/100,now());
  insert into public.activity_logs(organization_id,actor_user_id,contact_id,entity_type,entity_id,action,summary,metadata)
  values(i.organization_id,auth.uid(),i.contact_id,'payment',p.id,'payment.simulated_succeeded','Staging simulated payment; no money collected',jsonb_build_object('amountCents',amount_cents,'receipt',receipt));
  return jsonb_build_object('ok',true,'kind',event_kind,'paymentIntentId',intent);
 end if;
 select * into p from public.payments where invoice_id=i.id and organization_id=i.organization_id and left(stripe_payment_intent_id,8)='pi_demo_' and (status in ('succeeded','partially_refunded') or (event_kind='dispute_won' and dispute_amount_applied>0)) order by created_at desc limit 1 for update;
 if not found then raise exception 'Simulate a succeeded payment on this synthetic invoice first'; end if;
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
