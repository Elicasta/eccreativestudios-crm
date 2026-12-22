begin;
do $$
declare org uuid; u uuid:=gen_random_uuid(); c uuid;
begin
 select id into org from public.organizations where slug='ec-creative-studios';
 insert into auth.users(id,email,email_confirmed_at) values(u,'qa-owner-'||u||'@example.invalid',now());
 insert into public.organization_members(organization_id,user_id,role,status) values(org,u,'owner','active');
 insert into public.contacts(organization_id,first_name,email) values(org,'Synthetic test','qa@example.invalid') returning id into c;
 perform set_config('test.org',org::text,true);perform set_config('test.owner',u::text,true);perform set_config('test.contact',c::text,true);
end;$$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true),set_config('request.jwt.claim.role','authenticated',true);
do $$
declare org uuid:=current_setting('test.org')::uuid; c uuid:=current_setting('test.contact')::uuid; q uuid; line uuid; con uuid; invoice uuid; retry uuid; p public.proposals%rowtype;
begin
 q:=public.studio_create_builder_quote(org,c,null,'QA quote','[{"kind":"package","name":"Test package","quantity":1,"unitPriceCents":102000,"selected":true}]',3000,gen_random_uuid());
 perform public.staff_send_proposal(q);
 select id into line from public.proposal_items where proposal_id=q;
 p:=public.studio_qa_select_quote(q,1,array[line],true);
 if p.status<>'accepted' or p.accepted_by_name not like 'QA simulation%' then raise exception 'QA acceptance not labeled';end if;
 con:=public.staff_create_contract(q,'Test contract','[{"id":"scope","title":"Scope","body":"Synthetic"}]');
 perform public.staff_send_contract(con);
 invoice:=public.studio_qa_sign_and_invoice(con,gen_random_uuid());
 retry:=public.studio_qa_sign_and_invoice(con,gen_random_uuid());
 if retry<>invoice or (select total from public.invoices where id=invoice)<>1020 then raise exception 'Automatic snapshot/replay failed';end if;
 if (select deposit_cents from public.studio_invoice_quote_bindings where invoice_id=invoice)<>30600 then raise exception 'Deposit mismatch';end if;
 if exists(select 1 from public.signatures where contract_id=con) then raise exception 'Fake client signature created';end if;
 if (select state from public.studio_invoice_workflows where invoice_id=invoice)<>'review' then raise exception 'Invoice bypassed approval';end if;
end;$$;
reset role;
select 'QA-only quote acceptance and automatic invoice creation passed; no fake signature' as result;
rollback;