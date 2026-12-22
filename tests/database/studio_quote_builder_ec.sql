begin;
do $$
declare org uuid; u uuid:=gen_random_uuid(); client uuid:=gen_random_uuid(); c uuid;
begin
 select id into org from public.organizations where slug='ec-creative-studios';
 insert into auth.users(id,email,email_confirmed_at) values(u,'builder-'||u||'@example.invalid',now());
 insert into auth.users(id,email,email_confirmed_at) values(client,'client-builder-'||client||'@example.invalid',now());
 insert into public.organization_members(organization_id,user_id,role,status) values(org,u,'owner','active');
 insert into public.contacts(organization_id,first_name) values(org,'Synthetic builder') returning id into c;
 insert into public.client_portal_memberships(organization_id,user_id,contact_id,status) values(org,client,c,'active');
 perform set_config('test.client',client::text,true);
 perform set_config('test.org',org::text,true);perform set_config('test.owner',u::text,true);perform set_config('test.contact',c::text,true);
end;$$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true),set_config('request.jwt.claim.role','authenticated',true);
do $$
declare org uuid:=current_setting('test.org')::uuid; c uuid:=current_setting('test.contact')::uuid; q uuid; again uuid; k uuid:=gen_random_uuid(); package_id uuid; extra uuid; first_pkg uuid; con uuid; inv uuid; p public.proposals%rowtype; lines jsonb:='[{"kind":"package","name":"Essential","quantity":1,"unitPriceCents":100000,"selected":true,"saveCatalog":true},{"kind":"package","name":"Premium","quantity":1,"unitPriceCents":150000,"selected":false},{"kind":"addon","name":"Extra","quantity":2,"unitPriceCents":25000,"selected":false}]';
begin
 q:=public.studio_create_builder_quote(org,c,null,'Synthetic quote',lines,3000,k);
 again:=public.studio_create_builder_quote(org,c,null,'Synthetic quote',lines,3000,k);
 if q<>again then raise exception 'Duplicate quote';end if;
 if (select total from public.proposals where id=q)<>1000 then raise exception 'Initial total wrong';end if;
 select id into package_id from public.proposal_items where proposal_id=q and name='Premium';
 select id into first_pkg from public.proposal_items where proposal_id=q and name='Essential';
 select id into extra from public.proposal_items where proposal_id=q and name='Extra';
 perform public.staff_send_proposal(q);
 perform set_config('request.jwt.claim.sub',current_setting('test.client'),true);
 begin perform public.studio_select_builder_quote(q,1,array[package_id,first_pkg],false);raise exception 'Two packages allowed';exception when others then if sqlerrm='Two packages allowed' then raise;end if;end;
 p:=public.studio_select_builder_quote(q,1,array[package_id,extra],false);
 if p.total<>2000 or p.status<>'sent' then raise exception 'Save selection failed';end if;
 if p.version<>2 then raise exception 'Selection version not bumped';end if;
 begin perform public.studio_select_builder_quote(q,1,array[first_pkg],false);raise exception 'Stale selection allowed';exception when others then if sqlerrm='Stale selection allowed' then raise;end if;end;
 p:=public.studio_select_builder_quote(q,p.version,array[package_id,extra],true);
 if p.version<>3 then raise exception 'Acceptance version not bumped';end if;
 if p.total<>2000 or p.status<>'accepted' then raise exception 'Accept failed';end if;
 begin perform public.studio_select_builder_quote(q,1,array[first_pkg],true);raise exception 'Accepted choices mutated';exception when others then if sqlerrm='Accepted choices mutated' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
 reset role;
 insert into public.contracts(organization_id,contact_id,proposal_id,number,title,status) values(org,c,q,'TEST-'||k,'Synthetic signed contract','accepted') returning id into con;
 set local role authenticated;
 begin perform public.studio_create_snapshot_invoice(con,1,7,gen_random_uuid());raise exception 'Changed deposit allowed';exception when others then if sqlerrm='Changed deposit allowed' then raise;end if;end;
 inv:=public.studio_create_snapshot_invoice(con,60000,7,gen_random_uuid());
 if (select total from public.invoices where id=inv)<>2000 then raise exception 'Invoice total wrong';end if;
end;$$;
reset role;
select 'EC client selection and invoice deposit binding passed' as result;
rollback;