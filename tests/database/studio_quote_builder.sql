begin;
do $$
declare org uuid; u uuid:=gen_random_uuid(); c uuid;
begin
 select id into org from public.organizations where slug='the-story-room';
 insert into auth.users(id,email,email_confirmed_at) values(u,'builder-'||u||'@example.invalid',now());
 insert into public.organization_members(organization_id,user_id,role,status) values(org,u,'owner','active');
 insert into public.contacts(organization_id,first_name) values(org,'Synthetic builder') returning id into c;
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
 begin perform public.studio_select_builder_quote(q,1,array[package_id,first_pkg],false);raise exception 'Two packages allowed';exception when others then if sqlerrm='Two packages allowed' then raise;end if;end;
 p:=public.studio_select_builder_quote(q,1,array[package_id,extra],false);
 if p.total<>2000 or p.status<>'sent' then raise exception 'Save selection failed';end if;
 if p.version<>2 then raise exception 'Selection version not bumped';end if;
 begin perform public.studio_select_builder_quote(q,1,array[first_pkg],false);raise exception 'Stale selection allowed';exception when others then if sqlerrm='Stale selection allowed' then raise;end if;end;
 p:=public.studio_select_builder_quote(q,p.version,array[package_id,extra],true);
 if p.version<>3 then raise exception 'Acceptance version not bumped';end if;
 if p.total<>2000 or p.status<>'accepted' then raise exception 'Accept failed';end if;
 begin perform public.studio_select_builder_quote(q,1,array[first_pkg],true);raise exception 'Accepted choices mutated';exception when others then if sqlerrm='Accepted choices mutated' then raise;end if;end;
end;$$;
reset role;
select 'Builder defaults, retry, catalog save, exclusive choice, saved selection and immutable acceptance passed' as result;
rollback;