begin;
do $$
declare ec uuid; sr uuid; owner_id uuid:=gen_random_uuid(); client_ec uuid:=gen_random_uuid(); client_sr uuid:=gen_random_uuid(); econtact uuid; scontact uuid; e uuid; s uuid; c uuid; ec_contract uuid;
begin
 select id into ec from public.organizations where slug='ec-creative-studios';
 select id into sr from public.organizations where slug='the-story-room';
 insert into auth.users(id,email,email_confirmed_at) values
  (owner_id,'res-owner-'||owner_id||'@example.invalid',now()),
  (client_ec,'res-ec-'||client_ec||'@example.invalid',now()),
  (client_sr,'res-sr-'||client_sr||'@example.invalid',now());
 insert into public.organization_members(organization_id,user_id,role,status) values (ec,owner_id,'owner','active'),(sr,owner_id,'owner','active');
 insert into public.contacts(organization_id,first_name,email) values(ec,'Synthetic Reserve EC','res-ec-'||owner_id||'@example.invalid') returning id into econtact;
 insert into public.contacts(organization_id,first_name,email) values(sr,'Synthetic Reserve Story','res-sr-'||owner_id||'@example.invalid') returning id into scontact;
 insert into public.client_portal_memberships(organization_id,user_id,contact_id,status) values (ec,client_ec,econtact,'active'),(sr,client_sr,scontact,'active');
 insert into public.contracts(organization_id,contact_id,number,title,status) values(sr,scontact,'RES-SR-'||owner_id,'Synthetic signed contract','accepted') returning id into c;
 insert into public.contracts(organization_id,contact_id,number,title,status) values(ec,econtact,'RES-EC-'||owner_id,'Synthetic signed contract','accepted') returning id into ec_contract;
 insert into public.invoices(organization_id,contact_id,contract_id,number,subtotal,total) values(sr,scontact,c,'RES-SR-'||owner_id,200,200) returning id into s;
 insert into public.invoices(organization_id,contact_id,contract_id,number,subtotal,total) values(ec,econtact,ec_contract,'RES-EC-'||owner_id,100,100) returning id into e;
 insert into public.invoice_items(organization_id,invoice_id,name,unit_price) values(sr,s,'Test line',200),(ec,e,'Test line',100);
 perform set_config('test.ec',ec::text,true); perform set_config('test.sr',sr::text,true);
 perform set_config('test.owner',owner_id::text,true); perform set_config('test.client_ec',client_ec::text,true); perform set_config('test.client_sr',client_sr::text,true);
 perform set_config('test.e',e::text,true); perform set_config('test.s',s::text,true);
end;$$;

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true),set_config('request.jwt.claim.role','authenticated',true);
do $$
declare e uuid:=current_setting('test.e')::uuid; s uuid:=current_setting('test.s')::uuid;
begin
 perform public.studio_start_invoice_workflow(e,gen_random_uuid());
 perform public.studio_invoice_command(e,gen_random_uuid(),'approve','{}');
 perform public.studio_invoice_command(e,gen_random_uuid(),'report_transfer','{"reference":"DEMO-PX-RES"}');
 perform public.studio_invoice_command(e,gen_random_uuid(),'verify_transfer','{"reference":"DEMO-PX-RES","amountCents":10000,"currency":"USD"}');
 perform public.studio_start_invoice_workflow(s,gen_random_uuid());
 perform public.studio_invoice_command(s,gen_random_uuid(),'approve','{}');
 perform public.studio_save_zelle_settings(current_setting('test.sr')::uuid,'Story Room','payments@story.example.invalid','Use the invoice number',true);
end;$$;

select set_config('request.jwt.claim.sub',current_setting('test.client_ec'),true);
do $$
begin
 begin perform public.studio_reserve_invoice_payment(current_setting('test.e')::uuid,'stripe','full'); raise exception 'pixieset block skipped'; exception when others then if sqlerrm='pixieset block skipped' then raise; end if; end;
end;$$;

select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
select public.studio_verify_pixieset_collection(current_setting('test.e')::uuid,10000,false);
select set_config('request.jwt.claim.sub',current_setting('test.client_ec'),true);
do $$
begin
 begin perform public.studio_reserve_invoice_payment(current_setting('test.e')::uuid,'stripe','full'); raise exception 'verified positive Pixieset balance allowed competing checkout'; exception when others then if sqlerrm='verified positive Pixieset balance allowed competing checkout' then raise; end if; end;
end;$$;

select set_config('request.jwt.claim.sub',current_setting('test.client_sr'),true);
do $$
declare first public.studio_payment_reservations%rowtype; second public.studio_payment_reservations%rowtype;
begin
 first:=public.studio_reserve_invoice_payment(current_setting('test.s')::uuid,'stripe','full');
 second:=public.studio_reserve_invoice_payment(current_setting('test.s')::uuid,'stripe','full');
 if first.id<>second.id then raise exception 'retry created a second reservation'; end if;
 begin perform public.studio_reserve_invoice_payment(current_setting('test.s')::uuid,'stripe','deposit'); raise exception 'deposit competed with full'; exception when others then if sqlerrm='deposit competed with full' then raise; end if; end;
 begin perform public.studio_reserve_invoice_payment(current_setting('test.s')::uuid,'zelle','full'); raise exception 'zelle competed with stripe'; exception when others then if sqlerrm='zelle competed with stripe' then raise; end if; end;
 begin perform public.studio_report_zelle_payment(current_setting('test.s')::uuid,gen_random_uuid(),'full','too early',null); raise exception 'zelle reported without reservation'; exception when others then if sqlerrm='zelle reported without reservation' then raise; end if; end;
 perform set_config('test.reservation',first.id::text,true);
end;$$;

reset role;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$
declare s uuid:=current_setting('test.s')::uuid; sr uuid:=current_setting('test.sr')::uuid; p uuid;
begin
 perform public.studio_attach_checkout_session(current_setting('test.reservation')::uuid,'cs_test_res_1','https://checkout.stripe.test/res',now()+interval '1 hour');
 p:=public.studio_record_stripe_payment(sr,s,'pi_test_res_1','ch_test_res_1',200,'usd',now(),'card','full');
 if (select status from public.studio_payment_reservations where id=current_setting('test.reservation')::uuid)<>'settled' then raise exception 'stripe reservation not settled'; end if;
 perform public.studio_record_stripe_refund(sr,'pi_test_res_1','re_test_res_1',50,'pending');
 if (select amount_paid from public.invoices where id=s)<>200 then raise exception 'pending refund changed balance'; end if;
 perform public.studio_record_stripe_refund(sr,'pi_test_res_1','re_test_res_1',50,'succeeded');
 if (select amount_paid from public.invoices where id=s)<>150 then raise exception 'succeeded refund did not apply once'; end if;
 perform public.studio_record_stripe_refund(sr,'pi_test_res_1','re_test_res_1',50,'succeeded');
 if (select amount_paid from public.invoices where id=s)<>150 then raise exception 'duplicate refund applied twice'; end if;
 perform public.studio_record_stripe_refund(sr,'pi_test_res_1','re_test_res_2',25,'succeeded');
 if (select amount_paid from public.invoices where id=s)<>125 then raise exception 'second partial refund failed'; end if;
 perform public.studio_record_stripe_dispute(sr,'pi_test_res_1','dp_test_res_1','lost',125);
 if (select amount_paid from public.invoices where id=s)<>0 then raise exception 'lost dispute did not reopen remaining'; end if;
 perform public.studio_record_stripe_dispute(sr,'pi_test_res_1','dp_test_res_1','lost',125);
 if (select amount_paid from public.invoices where id=s)<>0 then raise exception 'lost dispute subtracted twice'; end if;
 perform public.studio_expire_stripe_reservation('cs_missing');
end;$$;
reset role;
select 'Reservation, Pixieset block, refund and dispute checks passed' as result;
rollback;
