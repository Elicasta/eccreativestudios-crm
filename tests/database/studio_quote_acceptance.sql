begin;
do $$
declare ec uuid; u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); c uuid;p uuid;a uuid;
begin
 select id into ec from public.organizations where slug='ec-creative-studios';
 insert into auth.users(id,email,email_confirmed_at) values(u,'quote-test-'||u||'@example.invalid',now()),(v,'quote-test-'||v||'@example.invalid',now());
 insert into public.contacts(organization_id,first_name) values(ec,'Synthetic Quote Client') returning id into c;
 insert into public.client_portal_memberships(organization_id,user_id,contact_id,status) values(ec,u,c,'active');
 insert into public.proposals(organization_id,contact_id,number,title,subtotal,total) values(ec,c,'TEST-'||u,'Synthetic quote',100,100) returning id into p;
 insert into public.proposal_items(organization_id,proposal_id,name,unit_price) values(ec,p,'Required',100);
 insert into public.proposal_items(organization_id,proposal_id,name,unit_price,is_optional,is_selected) values(ec,p,'Optional',25,true,false) returning id into a;
 update public.proposals set status='sent',sent_at=now() where id=p;
 perform set_config('test.quote_user',u::text,true);perform set_config('test.quote_other',v::text,true);perform set_config('test.quote',p::text,true);perform set_config('test.option',a::text,true);
end;$$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.quote_other'),true),set_config('request.jwt.claim.role','authenticated',true);
do $$begin
 begin perform public.studio_accept_quote(current_setting('test.quote')::uuid,1,array[current_setting('test.option')::uuid]);raise exception 'unrelated client accepted';exception when others then if sqlerrm='unrelated client accepted' then raise;end if;end;
end;$$;
select set_config('request.jwt.claim.sub',current_setting('test.quote_user'),true);
do $$
declare p uuid:=current_setting('test.quote')::uuid;a uuid:=current_setting('test.option')::uuid; q public.proposals%rowtype;
begin
 begin perform public.studio_accept_quote(p,2,array[a]);raise exception 'wrong version allowed';exception when others then if sqlerrm='wrong version allowed' then raise;end if;end;
 begin perform public.studio_accept_quote(p,1,array[gen_random_uuid()]);raise exception 'unknown item allowed';exception when others then if sqlerrm='unknown item allowed' then raise;end if;end;
 q:=public.studio_accept_quote(p,1,array[a]);
 if q.status<>'accepted' or q.total<>125 then raise exception 'selection not saved';end if;
 q:=public.studio_accept_quote(p,1,array[a]);if q.total<>125 then raise exception 'duplicate acceptance failed';end if;
 begin perform public.studio_accept_quote(p,1,'{}');raise exception 'accepted quote changed';exception when others then if sqlerrm='accepted quote changed' then raise;end if;end;
end;$$;
reset role;
select 'Quote ownership, stale version, item validation, recalculation and immutable acceptance checks passed' as result;

rollback;
