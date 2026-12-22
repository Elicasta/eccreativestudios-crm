begin;
do $$
declare ec uuid; sr uuid; u uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); econtact uuid; scontact uuid; c uuid; e uuid; s uuid;
begin
 select id into ec from public.organizations where slug='ec-creative-studios';
 select id into sr from public.organizations where slug='the-story-room';
 insert into auth.users(id,email,email_confirmed_at) values(u,'workflow-test-'||u||'@example.invalid',now()),(other,'workflow-test-'||other||'@example.invalid',now());
 insert into public.organization_members(organization_id,user_id,role,status) values(ec,u,'owner','active'),(sr,u,'owner','active'),(sr,other,'staff','active');
 insert into public.contacts(organization_id,first_name) values(ec,'Synthetic EC') returning id into econtact;
 insert into public.contacts(organization_id,first_name) values(sr,'Synthetic Story') returning id into scontact;
 insert into public.contracts(organization_id,contact_id,number,title,status) values(ec,econtact,'TEST-'||u,'Synthetic signed contract','accepted') returning id into c;
 insert into public.invoices(organization_id,contact_id,contract_id,number,subtotal,total) values(ec,econtact,c,'TEST-'||u,100,100) returning id into e;
 insert into public.invoices(organization_id,contact_id,number,subtotal,total) values(sr,scontact,'TEST-'||u,200,200) returning id into s;
 insert into public.invoice_items(organization_id,invoice_id,name,unit_price) values(ec,e,'Test line',100),(sr,s,'Test line',200);
 perform set_config('test.ec',ec::text,true);perform set_config('test.sr',sr::text,true);
 perform set_config('test.owner',u::text,true);perform set_config('test.other',other::text,true);
 perform set_config('test.e',e::text,true);perform set_config('test.s',s::text,true);
end;$$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true),set_config('request.jwt.claim.role','authenticated',true);
do $$
declare e uuid:=current_setting('test.e')::uuid;s uuid:=current_setting('test.s')::uuid; key uuid:=gen_random_uuid(); w public.studio_invoice_workflows%rowtype; n integer;
begin
 w:=public.studio_start_invoice_workflow(e,gen_random_uuid());
 if w.route<>'pixieset' or w.state<>'review' then raise exception 'EC enrollment failed';end if;
 perform public.studio_start_invoice_workflow(e,gen_random_uuid());
 begin perform public.staff_send_invoice(e); raise exception 'legacy send bypass'; exception when others then if sqlerrm='legacy send bypass' then raise; end if; end;
 update public.invoices set total=1 where id=e; get diagnostics n=row_count; if n<>0 then raise exception 'direct invoice update bypass';end if;
 w:=public.studio_invoice_command(e,key,'approve','{}');
 if w.state<>'approved' then raise exception 'approval failed';end if;
 perform public.studio_invoice_command(e,key,'approve','{}');
 perform public.studio_invoice_command(e,gen_random_uuid(),'approve','{}');
 if (select count(*) from public.studio_invoice_events where invoice_id=e and command='approve')<>1 then raise exception 'Approval duplicated';end if;
 begin perform public.studio_invoice_command(e,key,'report_transfer','{"reference":"DEMO-PX-TEST"}'); raise exception 'idempotency mismatch allowed'; exception when others then if sqlerrm='idempotency mismatch allowed' then raise;end if;end;
 begin perform public.studio_invoice_command(e,gen_random_uuid(),'report_transfer','{"reference":"LIVE-123"}'); raise exception 'live reference allowed'; exception when others then if sqlerrm='live reference allowed' then raise; end if; end;
 w:=public.studio_invoice_command(e,gen_random_uuid(),'report_transfer','{"reference":"DEMO-PX-TEST"}');
 begin perform public.studio_invoice_command(e,gen_random_uuid(),'verify_transfer','{"reference":"DEMO-PX-TEST","amountCents":1,"currency":"USD"}');raise exception 'wrong total allowed';exception when others then if sqlerrm='wrong total allowed' then raise;end if;end;
 w:=public.studio_invoice_command(e,gen_random_uuid(),'verify_transfer','{"reference":"DEMO-PX-TEST","amountCents":10000,"currency":"USD"}');
 if w.state<>'open' or (select status from public.invoices where id=e)<>'open' then raise exception 'verification failed';end if;
 w:=public.studio_start_invoice_workflow(s,gen_random_uuid());
 w:=public.studio_invoice_command(s,gen_random_uuid(),'approve','{}');
 if w.route<>'native' or w.state<>'open' then raise exception 'native approval failed';end if;
 begin perform public.studio_invoice_command(s,gen_random_uuid(),'report_transfer','{"reference":"DEMO-PX-TEST"}');raise exception 'native transfer allowed';exception when others then if sqlerrm='native transfer allowed' then raise;end if;end;
 begin perform public.studio_record_pixieset_payment(current_setting('test.ec')::uuid,e,'DEMO-PX-TEST','DEMO-R1',5000,'USD',now());raise exception 'browser payment allowed';exception when others then if sqlerrm='browser payment allowed' then raise;end if;end;
end;$$;
select set_config('request.jwt.claim.sub',current_setting('test.other'),true);
do $$
begin
 if exists(select 1 from public.studio_invoice_workflows) then raise exception 'staff saw owner-only workflow';end if;
 begin perform public.studio_invoice_command(current_setting('test.e')::uuid,gen_random_uuid(),'approve','{}');raise exception 'cross tenant command allowed';exception when others then if sqlerrm='cross tenant command allowed' then raise;end if;end;
end;$$;
reset role;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$
declare e uuid:=current_setting('test.e')::uuid; ec uuid:=current_setting('test.ec')::uuid; p uuid; duplicate uuid;
begin
 p:=public.studio_record_pixieset_payment(ec,e,'DEMO-PX-TEST','DEMO-R1',5000,'USD',now());
 duplicate:=public.studio_record_pixieset_payment(ec,e,'DEMO-PX-TEST','DEMO-R1',5000,'USD',now());
 if p<>duplicate or (select amount_paid from public.invoices where id=e)<>50 then raise exception 'duplicate receipt charged twice';end if;
 begin perform public.studio_record_pixieset_payment(ec,e,'DEMO-PX-TEST','DEMO-R2',5100,'USD',now());raise exception 'overpayment allowed';exception when others then if sqlerrm='overpayment allowed' then raise;end if;end;
 perform public.studio_record_pixieset_payment(ec,e,'DEMO-PX-TEST','DEMO-R2',5000,'USD',now());
 if (select status from public.invoices where id=e)<>'paid' then raise exception 'partial reconciliation failed';end if;
end;$$;
reset role;
select 'Workflow approval, tenant isolation, immutable invoice, replay, partial receipts and overpayment checks passed' as result;

rollback;
