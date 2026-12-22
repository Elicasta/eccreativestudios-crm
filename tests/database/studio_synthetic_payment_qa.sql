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

do $$
declare s uuid:=current_setting('test.s')::uuid;
begin
 perform public.studio_simulate_staging_payment_event(s,'payment_succeeded',5000);
 perform public.studio_simulate_staging_payment_event(s,'payment_succeeded',5000);
 if (select amount_paid from public.invoices where id=s)<>50 then raise exception 'duplicate synthetic payment'; end if;
 perform public.studio_simulate_staging_payment_event(s,'refund',1000);
 if (select amount_paid from public.invoices where id=s)<>40 then raise exception 'synthetic refund failed';end if;
 perform public.studio_simulate_staging_payment_event(s,'dispute_lost',4000);
 if (select amount_paid from public.invoices where id=s)<>0 then raise exception 'synthetic dispute failed';end if;
 perform public.studio_simulate_staging_payment_event(s,'dispute_won',4000);
 if (select amount_paid from public.invoices where id=s)<>40 then raise exception 'synthetic dispute restore failed';end if;
end;$$;
reset role;
select 'Synthetic payment, replay, refund, lost and won passed' as result;
rollback;