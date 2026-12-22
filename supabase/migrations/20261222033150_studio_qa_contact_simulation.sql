-- Isolated staging QA only. Never install in production.
create function studio_document_private.qa_is_synthetic_contact(org uuid,contact uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.contacts c where c.organization_id=org and c.id=contact and c.deleted_at is null and lower(split_part(coalesce(c.email,''),'@',2)) in ('example.com','example.invalid') and concat_ws(' ',c.first_name,c.last_name) ~* '(test|synthetic|demo|preview)');
$$;
revoke all on function studio_document_private.qa_is_synthetic_contact(uuid,uuid) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION studio_document_private.qa_select_quote(target_proposal_id uuid, expected_version integer, selected_optional_ids uuid[], accept_quote boolean)
 RETURNS public.proposals
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.proposals%rowtype; chosen uuid[]; old_choices uuid[]; base numeric; org_slug text; actor_name text;
begin
 if auth.uid() is null or expected_version is null or selected_optional_ids is null or cardinality(selected_optional_ids)>30 or accept_quote is null then raise exception 'Invalid selection';end if;
 select * into p from public.proposals where id=target_proposal_id and deleted_at is null for update;
 if not found then raise exception 'Quote unavailable';end if;
 select slug into org_slug from public.organizations where id=p.organization_id and deleted_at is null;
 if org_slug<>'ec-creative-studios' or not public.has_org_role(p.organization_id,array['owner','admin']::public.app_role[]) or not studio_document_private.qa_is_synthetic_contact(p.organization_id,p.contact_id) then raise exception 'Synthetic EC quote and owner/admin access required';end if;
 if p.studio_request_id is null then raise exception 'Not a builder quote';end if;
 if p.version<>expected_version then raise exception 'Quote changed; refresh';end if;
 select coalesce(array_agg(distinct x order by x),'{}'::uuid[]) into chosen from unnest(selected_optional_ids) x;
 if cardinality(chosen)<>cardinality(selected_optional_ids) or exists(select 1 from unnest(chosen) x where x is null or not exists(select 1 from public.proposal_items pi where pi.id=x and pi.proposal_id=p.id and pi.organization_id=p.organization_id and pi.is_optional)) then raise exception 'Invalid quote selection';end if;
 if (select count(*) from public.proposal_items where proposal_id=p.id and studio_choice_kind='package' and id=any(chosen))<>1 then raise exception 'Select exactly one package';end if;
 select coalesce(array_agg(id order by id),'{}'::uuid[]) into old_choices from public.proposal_items where proposal_id=p.id and is_optional and is_selected;
 if p.status='accepted' then if accept_quote and old_choices=chosen then return p;end if;raise exception 'Accepted quote locked';end if;
 if p.status not in ('sent','viewed') or (p.expires_at is not null and p.expires_at<now()) then raise exception 'Quote unavailable';end if;
 select sum(round(quantity*unit_price,2)) into base from public.proposal_items where proposal_id=p.id and organization_id=p.organization_id and (not is_optional or id=any(chosen));
 if base is null or base<=0 or p.discount_total<>0 or p.tax_total<>0 then raise exception 'Invalid quote total';end if;
 update public.proposal_items set is_selected=id=any(chosen) where proposal_id=p.id and is_optional;
 if accept_quote then
  select trim(concat_ws(' ',first_name,last_name)) into actor_name from public.contacts where id=p.contact_id and organization_id=p.organization_id;
  update public.proposals set subtotal=base,total=base,status='accepted',accepted_at=now(),accepted_by_name='QA simulation by studio owner (not client acceptance)' where id=p.id returning * into p;
 else
  update public.proposals set subtotal=base,total=base where id=p.id returning * into p;
 end if;
 insert into public.activity_logs(organization_id,actor_user_id,contact_id,entity_type,entity_id,action,summary) values(p.organization_id,auth.uid(),p.contact_id,'proposal',p.id,case when accept_quote then 'proposal.qa_simulated' else 'proposal.qa_selection_saved' end,'QA owner simulation; no live automations');
 return p;
end;$function$
;
revoke all on function studio_document_private.qa_select_quote(uuid,integer,uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function studio_document_private.qa_select_quote(uuid,integer,uuid[],boolean) to authenticated;
create function public.studio_qa_select_quote(target_proposal_id uuid,expected_version integer,selected_optional_ids uuid[],accept_quote boolean) returns public.proposals language sql security invoker set search_path='' as $$ select studio_document_private.qa_select_quote(target_proposal_id,expected_version,selected_optional_ids,accept_quote); $$;
revoke all on function public.studio_qa_select_quote(uuid,integer,uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.studio_qa_select_quote(uuid,integer,uuid[],boolean) to authenticated;

create function studio_document_private.qa_sign_and_invoice(target_contract_id uuid,request_id uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare c public.contracts%rowtype; p public.proposals%rowtype; invoice uuid;
begin
 if auth.uid() is null or request_id is null then raise exception 'QA owner required';end if;
 select * into c from public.contracts where id=target_contract_id and deleted_at is null for update;
 if not found or not public.has_org_role(c.organization_id,array['owner','admin']::public.app_role[]) or not studio_document_private.qa_is_synthetic_contact(c.organization_id,c.contact_id) or not exists(select 1 from public.organizations where id=c.organization_id and slug in ('ec-creative-studios','the-story-room')) then raise exception 'Synthetic contact and owner/admin required';end if;
 select * into p from public.proposals where id=c.proposal_id and organization_id=c.organization_id and contact_id=c.contact_id and deleted_at is null for update;
 if not found or p.status<>'accepted' or p.studio_request_id is null or p.studio_deposit_bps is null then raise exception 'Accepted builder quote required';end if;
 if c.status='accepted' then
  if not exists(select 1 from public.activity_logs where organization_id=c.organization_id and entity_id=c.id and action='contract.qa_simulated') then raise exception 'Contract was not accepted through QA simulation';end if;
 elsif c.status in ('sent','viewed') and (c.expires_at is null or c.expires_at>now()) then
  update public.contracts set status='accepted',signed_at=now() where id=c.id;
  insert into public.activity_logs(organization_id,actor_user_id,contact_id,entity_type,entity_id,action,summary) values(c.organization_id,auth.uid(),c.contact_id,'contract',c.id,'contract.qa_simulated','TEST ONLY: Owner simulated contract acceptance. No client signature recorded.');
 else raise exception 'Send the test contract before simulating signature';end if;
 invoice:=studio_document_private.create_snapshot_invoice(c.id,round(p.total*100*p.studio_deposit_bps/10000)::bigint,7,request_id);
 return invoice;
end;$$;
revoke all on function studio_document_private.qa_sign_and_invoice(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function studio_document_private.qa_sign_and_invoice(uuid,uuid) to authenticated;
create function public.studio_qa_sign_and_invoice(target_contract_id uuid,request_id uuid) returns uuid language sql security invoker set search_path='' as $$ select studio_document_private.qa_sign_and_invoice(target_contract_id,request_id); $$;
revoke all on function public.studio_qa_sign_and_invoice(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.studio_qa_sign_and_invoice(uuid,uuid) to authenticated;
