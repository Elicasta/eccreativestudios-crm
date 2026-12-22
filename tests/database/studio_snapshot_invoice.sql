begin;
do $$
declare ec uuid; u uuid:=gen_random_uuid(); contact uuid; quote uuid; contract uuid;
begin
 select id into ec from public.organizations where slug='ec-creative-studios';
 insert into auth.users(id,email,email_confirmed_at) values(u,'snapshot-test-'||u||'@example.invalid',now());
 insert into public.organization_members(organization_id,user_id,role,status) values(ec,u,'owner','active');
 insert into public.contacts(organization_id,first_name) values(ec,'Synthetic snapshot') returning id into contact;
 insert into public.proposals(organization_id,contact_id,number,title,subtotal,discount_total,tax_total,total) values(ec,contact,'TEST-'||u,'Synthetic quote',1550,50,75,1575) returning id into quote;
 insert into public.proposal_items(organization_id,proposal_id,name,quantity,unit_price,is_optional,is_selected,position) values(ec,quote,'Package',1,1250,false,true,1),(ec,quote,'Prints',2,150,true,true,2),(ec,quote,'Not selected',1,100,true,false,3);
 update public.proposals set status='accepted',accepted_at=now() where id=quote;
 insert into public.contracts(organization_id,contact_id,proposal_id,number,title,status) values(ec,contact,quote,'TEST-'||u,'Synthetic signed contract','accepted') returning id into contract;
 perform set_config('test.owner',u::text,true);perform set_config('test.contract',contract::text,true);
end;$$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true),set_config('request.jwt.claim.role','authenticated',true);
do $$
declare c uuid:=current_setting('test.contract')::uuid; invoice uuid; again uuid; w public.studio_invoice_workflows%rowtype;
begin
 invoice:=public.studio_create_snapshot_invoice(c,47250,7,gen_random_uuid());
 again:=public.studio_create_snapshot_invoice(c,47250,7,gen_random_uuid());
 if invoice<>again then raise exception 'Duplicate invoice';end if;
 if (select count(*) from public.invoice_items where invoice_id=invoice)<>2 then raise exception 'Incorrect selected lines';end if;
 if (select total from public.invoices where id=invoice)<>1575 then raise exception 'Incorrect invoice total';end if;
 select * into w from public.studio_invoice_workflows where invoice_id=invoice;
 if w.state<>'review' or w.snapshot->>'depositCents'<>'47250' or w.snapshot->>'remainingCents'<>'110250' then raise exception 'Incorrect workflow snapshot';end if;
 begin perform public.studio_create_snapshot_invoice(c,1,7,gen_random_uuid());raise exception 'Changed deposit allowed';exception when others then if sqlerrm='Changed deposit allowed' then raise;end if;end;
end;$$;
reset role;
select 'Snapshot invoice copies selected lines, taxes, discounts, deposit and prevents duplicate invoice' as result;
rollback;
