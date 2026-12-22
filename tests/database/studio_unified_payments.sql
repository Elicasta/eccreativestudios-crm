begin;
do $$
declare ec uuid; sr uuid; owner_id uuid:=gen_random_uuid(); staff_id uuid:=gen_random_uuid(); client_id uuid:=gen_random_uuid(); econtact uuid; scontact uuid; c uuid; e uuid; s uuid;
begin
 select id into ec from public.organizations where slug='ec-creative-studios';
 select id into sr from public.organizations where slug='the-story-room';
 insert into auth.users(id,email,email_confirmed_at) values
  (owner_id,'pay-owner-'||owner_id||'@example.invalid',now()),
  (staff_id,'pay-staff-'||staff_id||'@example.invalid',now()),
  (client_id,'pay-client-'||client_id||'@example.invalid',now());
 insert into public.organization_members(organization_id,user_id,role,status) values
  (ec,owner_id,'owner','active'),(sr,owner_id,'owner','active'),(ec,staff_id,'staff','active');
 insert into public.contacts(organization_id,first_name,email) values(ec,'Synthetic Pay EC','pay-ec-'||owner_id||'@example.invalid') returning id into econtact;
 insert into public.contacts(organization_id,first_name,email) values(sr,'Synthetic Pay Story','pay-sr-'||owner_id||'@example.invalid') returning id into scontact;
 insert into public.client_portal_memberships(organization_id,user_id,contact_id,status) values(sr,client_id,scontact,'active');
 insert into public.contracts(organization_id,contact_id,number,title,status) values(ec,econtact,'PAY-'||owner_id,'Synthetic signed contract','accepted') returning id into c;
 insert into public.invoices(organization_id,contact_id,contract_id,number,subtotal,total) values(ec,econtact,c,'PAY-EC-'||owner_id,100,100) returning id into e;
 insert into public.invoices(organization_id,contact_id,number,subtotal,total) values(sr,scontact,'PAY-SR-'||owner_id,200,200) returning id into s;
 insert into public.invoice_items(organization_id,invoice_id,name,unit_price) values(ec,e,'Test line',100),(sr,s,'Test line',200);
 perform set_config('test.ec',ec::text,true); perform set_config('test.sr',sr::text,true);
 perform set_config('test.owner',owner_id::text,true); perform set_config('test.staff',staff_id::text,true); perform set_config('test.client',client_id::text,true);
 perform set_config('test.e',e::text,true); perform set_config('test.s',s::text,true);
end;$$;

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true),set_config('request.jwt.claim.role','authenticated',true);
do $$
declare e uuid:=current_setting('test.e')::uuid; s uuid:=current_setting('test.s')::uuid; w public.studio_invoice_workflows%rowtype;
begin
 perform public.studio_start_invoice_workflow(e,gen_random_uuid());
 w:=public.studio_invoice_command(e,gen_random_uuid(),'approve','{}');
 perform public.studio_invoice_command(e,gen_random_uuid(),'report_transfer','{"reference":"DEMO-PX-PAY"}');
 perform public.studio_invoice_command(e,gen_random_uuid(),'verify_transfer','{"reference":"DEMO-PX-PAY","amountCents":10000,"currency":"USD"}');
 perform public.studio_start_invoice_workflow(s,gen_random_uuid());
 perform public.studio_invoice_command(s,gen_random_uuid(),'approve','{}');
 perform public.studio_save_zelle_settings(current_setting('test.sr')::uuid,'Story Room','payments@story.example.invalid','Use the invoice number',true);
 perform public.studio_save_zelle_settings(current_setting('test.ec')::uuid,'EC Creative Studios','payments@eccs.example.invalid','Use the invoice number',true);
end;$$;

select set_config('request.jwt.claim.sub',current_setting('test.staff'),true);
do $$
begin
 begin perform public.studio_save_zelle_settings(current_setting('test.ec')::uuid,'Nope','staff@example.invalid','x',true); raise exception 'staff saved zelle'; exception when others then if sqlerrm='staff saved zelle' then raise; end if; end;
end;$$;

select set_config('request.jwt.claim.sub',current_setting('test.client'),true);
do $$
declare report public.studio_zelle_reports%rowtype;
begin
 perform public.studio_reserve_invoice_payment(current_setting('test.s')::uuid,'zelle','full');
 report:=public.studio_report_zelle_payment(current_setting('test.s')::uuid,gen_random_uuid(),'full','Sent from demo bank',null);
 if report.status<>'pending' then raise exception 'zelle report not pending'; end if;
 if (select status from public.invoices where id=current_setting('test.s')::uuid)<>'open' then raise exception 'client claim marked invoice paid'; end if;
 if (select amount_paid from public.invoices where id=current_setting('test.s')::uuid)<>0 then raise exception 'client claim changed amount paid'; end if;
 perform set_config('test.report',report.id::text,true);
 begin perform public.studio_verify_zelle_payment(report.id,gen_random_uuid(),'DEMO-ZELLE-1',20000,current_setting('test.s')::uuid,current_setting('test.sr')::uuid); raise exception 'client verified zelle'; exception when others then if sqlerrm='client verified zelle' then raise; end if; end;
end;$$;

select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
do $$
declare report public.studio_zelle_reports%rowtype;
begin
 begin perform public.studio_verify_zelle_payment(current_setting('test.report')::uuid,gen_random_uuid(),'LIVE-BANK-1',20000,current_setting('test.s')::uuid,current_setting('test.sr')::uuid); raise exception 'live bank reference allowed'; exception when others then if sqlerrm='live bank reference allowed' then raise; end if; end;
 begin perform public.studio_verify_zelle_payment(current_setting('test.report')::uuid,gen_random_uuid(),'DEMO-ZELLE-1',20000,current_setting('test.e')::uuid,current_setting('test.ec')::uuid); raise exception 'cross invoice zelle verify allowed'; exception when others then if sqlerrm='cross invoice zelle verify allowed' then raise; end if; end;
 report:=public.studio_verify_zelle_payment(current_setting('test.report')::uuid,gen_random_uuid(),'DEMO-ZELLE-1',20000,current_setting('test.s')::uuid,current_setting('test.sr')::uuid);
 if report.status<>'verified' then raise exception 'owner verification failed'; end if;
 if (select status from public.invoices where id=current_setting('test.s')::uuid)<>'paid' then raise exception 'verified zelle did not settle invoice'; end if;
 report:=public.studio_verify_zelle_payment(current_setting('test.report')::uuid,gen_random_uuid(),'DEMO-ZELLE-1',20000,current_setting('test.s')::uuid,current_setting('test.sr')::uuid);
 if (select count(*) from public.payments where invoice_id=current_setting('test.s')::uuid)<>1 then raise exception 'duplicate zelle receipt'; end if;
 perform public.studio_verify_pixieset_collection(current_setting('test.e')::uuid,10000,false);
end;$$;

reset role;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$
declare e uuid:=current_setting('test.e')::uuid; ec uuid:=current_setting('test.ec')::uuid; p uuid; duplicate uuid;
begin
 p:=public.studio_record_stripe_payment(ec,e,'pi_test_demo_1','ch_test_demo_1',40,'usd',now(),'apple_pay','deposit');
 duplicate:=public.studio_record_stripe_payment(ec,e,'pi_test_demo_1','ch_test_demo_1',40,'usd',now(),'apple_pay','deposit');
 if p<>duplicate or (select amount_paid from public.invoices where id=e)<>40 then raise exception 'duplicate stripe payment charged twice'; end if;
 begin perform public.studio_record_pixieset_payment(ec,e,'DEMO-PX-PAY','DEMO-R-OVER',6100,'USD',now()); raise exception 'pixieset overpay after stripe'; exception when others then if sqlerrm='pixieset overpay after stripe' then raise; end if; end;
 perform public.studio_record_pixieset_payment(ec,e,'DEMO-PX-PAY','DEMO-R-BAL',6000,'USD',now());
 if (select status from public.invoices where id=e)<>'paid' then raise exception 'cross channel settlement failed'; end if;
 begin perform public.studio_record_pixieset_payment(current_setting('test.sr')::uuid,current_setting('test.s')::uuid,'DEMO-PX-NONE','DEMO-R-STORY',100,'USD',now()); raise exception 'story pixieset allowed'; exception when others then if sqlerrm='story pixieset allowed' then raise; end if; end;
 perform public.studio_record_stripe_refund(ec,'pi_test_demo_1','re_test_demo_1',40,'succeeded');
 if (select amount_paid from public.invoices where id=e)<>60 then raise exception 'refund did not reopen balance'; end if;
 perform public.studio_record_stripe_dispute(ec,'pi_test_demo_1','dp_test_demo_1','needs_response');
 if (select dispute_status from public.payments where stripe_payment_intent_id='pi_test_demo_1')<>'needs_response' then raise exception 'dispute not recorded'; end if;
end;$$;
reset role;
select 'Unified Stripe, Zelle verification, Pixieset remainder and Story Room isolation checks passed' as result;
rollback;
