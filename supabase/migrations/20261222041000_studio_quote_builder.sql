-- Staging only: never migrate production until provider routing is approved.
alter table public.proposals add column studio_deposit_bps integer check(studio_deposit_bps between 0 and 10000), add column studio_request_id uuid, add column studio_request_hash text;
create unique index studio_quote_request_unique on public.proposals(organization_id,studio_request_id) where studio_request_id is not null;
alter table public.proposal_items add column studio_choice_kind text check(studio_choice_kind in ('package','addon','required'));

create function studio_document_private.create_builder_quote(org_id uuid,target_contact_id uuid,target_opportunity_id uuid,proposal_title text,lines jsonb,deposit_bps integer,request_id uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare q uuid; n text; l jsonb; line_kind text; qty numeric; unit_cents bigint; amount numeric:=0; package_count integer:=0; selected_packages integer:=0; pos integer:=0; item_name text; item_desc text; chosen boolean; catalog_id uuid; catalog public.packages%rowtype; fingerprint text; prev public.proposals%rowtype;
begin
 if auth.uid() is null or not public.has_org_role(org_id,array['owner','admin','manager','staff']::public.app_role[]) or not exists(select 1 from public.organizations where id=org_id and slug in ('ec-creative-studios','the-story-room') and currency='USD' and deleted_at is null) then raise exception 'Workspace access denied';end if;
 if not exists(select 1 from public.contacts where id=target_contact_id and organization_id=org_id and deleted_at is null) then raise exception 'Contact not found';end if;
 if target_opportunity_id is not null and not exists(select 1 from public.opportunities where id=target_opportunity_id and organization_id=org_id and contact_id=target_contact_id and deleted_at is null) then raise exception 'Opportunity not found';end if;
 if request_id is null or deposit_bps is null or deposit_bps not between 0 and 10000 or proposal_title is null or length(trim(proposal_title)) not between 1 and 180 or jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) not between 1 and 30 then raise exception 'Invalid quote';end if;
 fingerprint:=md5(jsonb_build_array(target_contact_id,target_opportunity_id,proposal_title,lines,deposit_bps)::text);
 perform pg_advisory_xact_lock(hashtextextended(org_id::text||request_id::text,0));
 select * into prev from public.proposals where organization_id=org_id and studio_request_id=request_id;
 if found then if prev.studio_request_hash<>fingerprint then raise exception 'Conflicting quote request';end if;return prev.id;end if;
 n:=public.next_document_number(org_id,'proposal');
 insert into public.proposals(organization_id,contact_id,opportunity_id,number,title,currency,subtotal,total,terms,expires_at,created_by,studio_deposit_bps,studio_request_id,studio_request_hash)
 values(org_id,target_contact_id,target_opportunity_id,n,trim(proposal_title),'USD',0,0,'Pricing and availability reserved until the expiration date.',now()+interval '14 days',auth.uid(),deposit_bps,request_id,fingerprint) returning id into q;
 for l in select value from jsonb_array_elements(lines) loop
  line_kind:=l->>'kind'; qty:=(l->>'quantity')::numeric; unit_cents:=(l->>'unitPriceCents')::bigint; item_name:=trim(l->>'name'); item_desc:=nullif(trim(l->>'description'),'');chosen:=coalesce((l->>'selected')::boolean,false);catalog_id:=nullif(l->>'catalogId','')::uuid;
  if line_kind is null or line_kind not in ('package','addon','required') or qty is null or qty<=0 or qty>1000 or qty<>round(qty,2) or unit_cents is null or unit_cents<0 or unit_cents>100000000 or item_name is null or length(item_name) not between 1 and 180 or length(coalesce(item_desc,''))>2000 then raise exception 'Invalid quote line';end if;
  if line_kind='package' then package_count:=package_count+1;if qty<>1 then raise exception 'Package quantity must be one';end if;if chosen then selected_packages:=selected_packages+1;end if;end if;
  if line_kind='required' then chosen:=true;end if;
  if catalog_id is not null then
   select * into catalog from public.packages where id=catalog_id and organization_id=org_id and is_active;
   if not found then raise exception 'Catalog item not available';end if;
   if coalesce(catalog.details->>'studioQuoteKind','package')<>line_kind then raise exception 'Catalog type mismatch';end if;
   -- Taking a catalog entry copies its current name and price; quote-specific overrides are explicit staff inputs.
  elsif coalesce((l->>'saveCatalog')::boolean,false) and line_kind in ('package','addon') then
   if not public.has_org_role(org_id,array['owner','admin']::public.app_role[]) then raise exception 'Only owner/admin may save catalog prices';end if;
   insert into public.packages(organization_id,name,description,price,details) values(org_id,item_name,item_desc,unit_cents/100.0,jsonb_build_object('studioQuoteKind',line_kind)) returning id into catalog_id;
  end if;
  insert into public.proposal_items(organization_id,proposal_id,package_id,name,description,quantity,unit_price,is_optional,is_selected,position,studio_choice_kind)
  values(org_id,q,catalog_id,item_name,item_desc,qty,unit_cents/100.0,line_kind<>'required',chosen,pos,line_kind);
  if chosen then amount:=amount+round(qty*unit_cents/100.0,2);end if;pos:=pos+1;
 end loop;
 if package_count<1 or selected_packages<>1 or amount<=0 then raise exception 'Choose exactly one default package and a positive total';end if;
 update public.proposals set subtotal=amount,total=amount where id=q;
 insert into public.activity_logs(organization_id,actor_user_id,contact_id,entity_type,entity_id,action,summary) values(org_id,auth.uid(),target_contact_id,'proposal',q,'proposal.created','Builder quote created');
 return q;
end;$$;
revoke all on function studio_document_private.create_builder_quote(uuid,uuid,uuid,text,jsonb,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function studio_document_private.create_builder_quote(uuid,uuid,uuid,text,jsonb,integer,uuid) to authenticated;
create function public.studio_create_builder_quote(org_id uuid,target_contact_id uuid,target_opportunity_id uuid,proposal_title text,lines jsonb,deposit_bps integer,request_id uuid) returns uuid language sql security invoker set search_path='' as $$ select studio_document_private.create_builder_quote(org_id,target_contact_id,target_opportunity_id,proposal_title,lines,deposit_bps,request_id); $$;
revoke all on function public.studio_create_builder_quote(uuid,uuid,uuid,text,jsonb,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.studio_create_builder_quote(uuid,uuid,uuid,text,jsonb,integer,uuid) to authenticated;

create function studio_document_private.select_builder_quote(target_proposal_id uuid,expected_version integer,selected_optional_ids uuid[],accept_quote boolean) returns public.proposals language plpgsql security definer set search_path='' as $$
declare p public.proposals%rowtype; chosen uuid[]; old_choices uuid[]; base numeric; org_slug text; actor_name text;
begin
 if auth.uid() is null or expected_version is null or selected_optional_ids is null or cardinality(selected_optional_ids)>30 or accept_quote is null then raise exception 'Invalid selection';end if;
 select * into p from public.proposals where id=target_proposal_id and deleted_at is null for update;
 if not found then raise exception 'Quote unavailable';end if;
 select slug into org_slug from public.organizations where id=p.organization_id and deleted_at is null;
 if org_slug='ec-creative-studios' then if not public.is_portal_contact(p.organization_id,p.contact_id) then raise exception 'Quote unavailable';end if;
 elsif org_slug='the-story-room' then if not public.has_org_role(p.organization_id,array['owner','admin']::public.app_role[]) then raise exception 'Quote unavailable';end if;
 else raise exception 'Quote unavailable';end if;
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
  update public.proposals set subtotal=base,total=base,status='accepted',accepted_at=now(),accepted_by_name=case when org_slug='the-story-room' then 'Studio staff (internal)' else actor_name end where id=p.id returning * into p;
 else
  update public.proposals set subtotal=base,total=base where id=p.id returning * into p;
 end if;
 insert into public.activity_logs(organization_id,actor_user_id,contact_id,entity_type,entity_id,action,summary) values(p.organization_id,auth.uid(),p.contact_id,'proposal',p.id,case when accept_quote then 'proposal.accepted' else 'proposal.selection.saved' end,'Test quote choices saved; no live automations');
 return p;
end;$$;
revoke all on function studio_document_private.select_builder_quote(uuid,integer,uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function studio_document_private.select_builder_quote(uuid,integer,uuid[],boolean) to authenticated;
create function public.studio_select_builder_quote(target_proposal_id uuid,expected_version integer,selected_optional_ids uuid[],accept_quote boolean) returns public.proposals language sql security invoker set search_path='' as $$ select studio_document_private.select_builder_quote(target_proposal_id,expected_version,selected_optional_ids,accept_quote); $$;
revoke all on function public.studio_select_builder_quote(uuid,integer,uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.studio_select_builder_quote(uuid,integer,uuid[],boolean) to authenticated;

-- Reject invalid direct acceptance and protect the frozen terms in either workspace.
create function studio_document_private.builder_quote_guard() returns trigger language plpgsql set search_path='' as $$
declare expected numeric;
begin
 if old.studio_request_id is null then if tg_op='DELETE' then return old;end if;return new;end if;
 if tg_op='DELETE' then if old.status<>'draft' then raise exception 'Published quote locked';end if;return old;end if;
 if old.status<>'draft' and (new.studio_deposit_bps,new.studio_request_id,new.studio_request_hash,new.organization_id,new.contact_id,new.title,new.version,new.terms,new.currency,new.tax_total,new.discount_total,new.deleted_at) is distinct from (old.studio_deposit_bps,old.studio_request_id,old.studio_request_hash,old.organization_id,old.contact_id,old.title,old.version,old.terms,old.currency,old.tax_total,old.discount_total,old.deleted_at) then raise exception 'Published quote terms locked';end if;
 if old.status='accepted' and (new.status,new.total,new.subtotal) is distinct from (old.status,old.total,old.subtotal) then raise exception 'Accepted quote locked';end if;
 if old.status<>'draft' and current_user in ('authenticated','anon') and (new.status,new.total,new.subtotal) is distinct from (old.status,old.total,old.subtotal) then raise exception 'Use authorized quote action';end if;
 if new.status in ('sent','viewed','accepted') then
  if (select count(*) from public.proposal_items where proposal_id=new.id and studio_choice_kind='package' and is_selected)<>1 then raise exception 'Exactly one package required';end if;
  select sum(round(quantity*unit_price,2)) into expected from public.proposal_items where proposal_id=new.id and (not is_optional or is_selected);
  if expected is null or expected<=0 or expected<>new.subtotal or new.total<>new.subtotal or new.tax_total<>0 or new.discount_total<>0 then raise exception 'Quote totals do not match';end if;
 end if;return new;
end;$$;
create trigger studio_builder_quote_guard before update or delete on public.proposals for each row execute function studio_document_private.builder_quote_guard();
create function studio_document_private.builder_item_guard() returns trigger language plpgsql set search_path='' as $$
declare p public.proposals%rowtype;
begin
 select * into p from public.proposals where id=case when tg_op='DELETE' then old.proposal_id else new.proposal_id end for update;
 if p.studio_request_id is not null and p.status<>'draft' then
  if tg_op<>'UPDATE' or p.status not in ('sent','viewed') or current_user in ('authenticated','anon') then raise exception 'Published quote items locked';end if;
  if (to_jsonb(new)-'is_selected')<>(to_jsonb(old)-'is_selected') then raise exception 'Published quote items locked';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;
create trigger studio_builder_item_guard before insert or update or delete on public.proposal_items for each row execute function studio_document_private.builder_item_guard();
create function studio_document_private.builder_deposit_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.proposals%rowtype;
begin
 select * into p from public.proposals where id=new.proposal_id;
 if p.studio_deposit_bps is not null and new.deposit_cents<>round(p.total*100*p.studio_deposit_bps/10000) then raise exception 'Deposit differs from accepted quote terms';end if;return new;
end;$$;
create trigger studio_builder_deposit_guard before insert on public.studio_invoice_quote_bindings for each row execute function studio_document_private.builder_deposit_guard();
revoke all on function studio_document_private.builder_quote_guard(),studio_document_private.builder_item_guard(),studio_document_private.builder_deposit_guard() from public,anon,authenticated;

-- Generic portal acceptance must not bypass builder selection or start live automations.
create or replace function public.portal_accept_proposal(target_proposal_id uuid,signer_name text) returns public.proposals language plpgsql security definer set search_path='' as $$
declare proposal public.proposals%rowtype;
begin
 select * into proposal from public.proposals where id=target_proposal_id and deleted_at is null for update;
 if not found or not public.is_portal_contact(proposal.organization_id,proposal.contact_id) then raise exception 'proposal not found';end if;
 if proposal.studio_request_id is not null then raise exception 'Use studio quote selection';end if;
 if proposal.status not in ('sent','viewed') then raise exception 'proposal cannot be accepted';end if;
 if proposal.expires_at is not null and proposal.expires_at<now() then raise exception 'proposal has expired';end if;
 update public.proposals set status='accepted',accepted_at=now(),accepted_by_name=trim(signer_name) where id=proposal.id returning * into proposal;
 insert into public.activity_logs(organization_id,actor_user_id,contact_id,entity_type,entity_id,action,summary) values(proposal.organization_id,auth.uid(),proposal.contact_id,'proposal',proposal.id,'proposal.accepted',concat(proposal.number,' accepted by client'));
 insert into public.automation_runs(organization_id,automation_id,entity_type,entity_id,deduplication_key) select proposal.organization_id,a.id,'contact',proposal.contact_id,concat('proposal:',proposal.id,':accepted:',a.id) from public.automations a where a.organization_id=proposal.organization_id and a.enabled and not a.test_mode and a.trigger_type='proposal.accepted' on conflict (organization_id,deduplication_key) do nothing;
 return proposal;
end;$$;
