-- Isolated staging QA: versioned selections and idempotent approval.
CREATE OR REPLACE FUNCTION studio_document_private.quote_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare slug text;
begin
 select o.slug into slug from public.organizations o where o.id=old.organization_id;
 if slug='ec-creative-studios' and old.status<>'draft' then
  if tg_op='DELETE' then raise exception 'Published quote cannot be deleted'; end if;
  if new.organization_id<>old.organization_id or new.contact_id<>old.contact_id or new.number<>old.number or new.currency<>old.currency or new.discount_total<>old.discount_total or new.tax_total<>old.tax_total or new.deleted_at is distinct from old.deleted_at or new.terms is distinct from old.terms then raise exception 'Published quote terms are immutable';end if;
  if new.version<>old.version and not (old.studio_request_id is not null and old.status in ('sent','viewed') and current_user not in ('authenticated','anon') and new.version=old.version+1) then raise exception 'Published quote version is immutable';end if;
  if (new.subtotal<>old.subtotal or new.total<>old.total) and (old.status not in ('sent','viewed') or current_user in ('authenticated','anon')) then raise exception 'Published quote pricing is immutable';end if;
  if new.status<>old.status and current_user in ('authenticated','anon') then raise exception 'Use the authorized quote action';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$function$
;
CREATE OR REPLACE FUNCTION studio_document_private.builder_quote_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare expected numeric;
begin
 if old.studio_request_id is null then if tg_op='DELETE' then return old;end if;return new;end if;
 if tg_op='DELETE' then if old.status<>'draft' then raise exception 'Published quote locked';end if;return old;end if;
 if old.status<>'draft' and (new.studio_deposit_bps,new.studio_request_id,new.studio_request_hash,new.organization_id,new.contact_id,new.title,new.terms,new.currency,new.tax_total,new.discount_total,new.deleted_at) is distinct from (old.studio_deposit_bps,old.studio_request_id,old.studio_request_hash,old.organization_id,old.contact_id,old.title,old.terms,old.currency,old.tax_total,old.discount_total,old.deleted_at) then raise exception 'Published quote terms locked';end if;
 if old.status<>'draft' and new.version<>old.version and not (old.status in ('sent','viewed') and current_user not in ('authenticated','anon') and new.version=old.version+1) then raise exception 'Published quote version locked';end if;
 if old.status='accepted' and (new.status,new.total,new.subtotal) is distinct from (old.status,old.total,old.subtotal) then raise exception 'Accepted quote locked';end if;
 if old.status<>'draft' and current_user in ('authenticated','anon') and (new.status,new.total,new.subtotal) is distinct from (old.status,old.total,old.subtotal) then raise exception 'Use authorized quote action';end if;
 if new.status in ('sent','viewed','accepted') then
  if (select count(*) from public.proposal_items where proposal_id=new.id and studio_choice_kind='package' and is_selected)<>1 then raise exception 'Exactly one package required';end if;
  select sum(round(quantity*unit_price,2)) into expected from public.proposal_items where proposal_id=new.id and (not is_optional or is_selected);
  if expected is null or expected<=0 or expected<>new.subtotal or new.total<>new.subtotal or new.tax_total<>0 or new.discount_total<>0 then raise exception 'Quote totals do not match';end if;
 end if;return new;
end;$function$
;
CREATE OR REPLACE FUNCTION studio_document_private.select_builder_quote(target_proposal_id uuid, expected_version integer, selected_optional_ids uuid[], accept_quote boolean)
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
 if org_slug='ec-creative-studios' then if not public.is_portal_contact(p.organization_id,p.contact_id) then raise exception 'Quote unavailable';end if;
 elsif org_slug='the-story-room' then if not public.has_org_role(p.organization_id,array['owner','admin']::public.app_role[]) then raise exception 'Quote unavailable';end if;
 else raise exception 'Quote unavailable';end if;
 if p.studio_request_id is null then raise exception 'Not a builder quote';end if;
 select coalesce(array_agg(distinct x order by x),'{}'::uuid[]) into chosen from unnest(selected_optional_ids) x;
 if cardinality(chosen)<>cardinality(selected_optional_ids) or exists(select 1 from unnest(chosen) x where x is null or not exists(select 1 from public.proposal_items pi where pi.id=x and pi.proposal_id=p.id and pi.organization_id=p.organization_id and pi.is_optional)) then raise exception 'Invalid quote selection';end if;
 if (select count(*) from public.proposal_items where proposal_id=p.id and studio_choice_kind='package' and id=any(chosen))<>1 then raise exception 'Select exactly one package';end if;
 select coalesce(array_agg(id order by id),'{}'::uuid[]) into old_choices from public.proposal_items where proposal_id=p.id and is_optional and is_selected;
 if p.status='accepted' then if accept_quote and old_choices=chosen and expected_version in (p.version,p.version-1) then return p;end if;raise exception 'Accepted quote locked';end if;
 if p.version<>expected_version then raise exception 'Quote changed; refresh';end if;
 if p.status not in ('sent','viewed') or (p.expires_at is not null and p.expires_at<now()) then raise exception 'Quote unavailable';end if;
 select sum(round(quantity*unit_price,2)) into base from public.proposal_items where proposal_id=p.id and organization_id=p.organization_id and (not is_optional or id=any(chosen));
 if base is null or base<=0 or p.discount_total<>0 or p.tax_total<>0 then raise exception 'Invalid quote total';end if;
 update public.proposal_items set is_selected=id=any(chosen) where proposal_id=p.id and is_optional;
 if accept_quote then
  select trim(concat_ws(' ',first_name,last_name)) into actor_name from public.contacts where id=p.contact_id and organization_id=p.organization_id;
  update public.proposals set version=version+1,subtotal=base,total=base,status='accepted',accepted_at=now(),accepted_by_name=case when org_slug='the-story-room' then 'Studio staff (internal)' else actor_name end where id=p.id returning * into p;
 else
  update public.proposals set version=version+1,subtotal=base,total=base where id=p.id returning * into p;
 end if;
 insert into public.activity_logs(organization_id,actor_user_id,contact_id,entity_type,entity_id,action,summary) values(p.organization_id,auth.uid(),p.contact_id,'proposal',p.id,case when accept_quote then 'proposal.accepted' else 'proposal.selection.saved' end,'Test quote choices saved; no live automations');
 return p;
end;$function$
;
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
 select coalesce(array_agg(distinct x order by x),'{}'::uuid[]) into chosen from unnest(selected_optional_ids) x;
 if cardinality(chosen)<>cardinality(selected_optional_ids) or exists(select 1 from unnest(chosen) x where x is null or not exists(select 1 from public.proposal_items pi where pi.id=x and pi.proposal_id=p.id and pi.organization_id=p.organization_id and pi.is_optional)) then raise exception 'Invalid quote selection';end if;
 if (select count(*) from public.proposal_items where proposal_id=p.id and studio_choice_kind='package' and id=any(chosen))<>1 then raise exception 'Select exactly one package';end if;
 select coalesce(array_agg(id order by id),'{}'::uuid[]) into old_choices from public.proposal_items where proposal_id=p.id and is_optional and is_selected;
 if p.status='accepted' then if accept_quote and old_choices=chosen and expected_version in (p.version,p.version-1) then return p;end if;raise exception 'Accepted quote locked';end if;
 if p.version<>expected_version then raise exception 'Quote changed; refresh';end if;
 if p.status not in ('sent','viewed') or (p.expires_at is not null and p.expires_at<now()) then raise exception 'Quote unavailable';end if;
 select sum(round(quantity*unit_price,2)) into base from public.proposal_items where proposal_id=p.id and organization_id=p.organization_id and (not is_optional or id=any(chosen));
 if base is null or base<=0 or p.discount_total<>0 or p.tax_total<>0 then raise exception 'Invalid quote total';end if;
 update public.proposal_items set is_selected=id=any(chosen) where proposal_id=p.id and is_optional;
 if accept_quote then
  select trim(concat_ws(' ',first_name,last_name)) into actor_name from public.contacts where id=p.contact_id and organization_id=p.organization_id;
  update public.proposals set version=version+1,subtotal=base,total=base,status='accepted',accepted_at=now(),accepted_by_name='QA simulation by studio owner (not client acceptance)' where id=p.id returning * into p;
 else
  update public.proposals set version=version+1,subtotal=base,total=base where id=p.id returning * into p;
 end if;
 insert into public.activity_logs(organization_id,actor_user_id,contact_id,entity_type,entity_id,action,summary) values(p.organization_id,auth.uid(),p.contact_id,'proposal',p.id,case when accept_quote then 'proposal.qa_simulated' else 'proposal.qa_selection_saved' end,case when accept_quote then 'QA owner accepted test quote (not client acceptance)' else 'QA owner saved test quote selections' end);
 return p;
end;$function$
;
CREATE OR REPLACE FUNCTION studio_document_private.studio_invoice_command(target_invoice_id uuid, request_id uuid, action_name text, input jsonb DEFAULT '{}'::jsonb)
 RETURNS public.studio_invoice_workflows
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.invoices%rowtype; w public.studio_invoice_workflows%rowtype; previous public.studio_invoice_events%rowtype; role_name text; ref text;
begin
 if auth.uid() is null or request_id is null or input is null or jsonb_typeof(input)<>'object' or length(input::text)>1500 then raise exception 'Invalid command'; end if;
 select * into i from public.invoices where id=target_invoice_id and deleted_at is null for update;
 if not found or not public.has_org_role(i.organization_id,array['owner','admin']::public.app_role[]) then raise exception 'Invoice not found or access denied'; end if;
 select * into w from public.studio_invoice_workflows where invoice_id=i.id and organization_id=i.organization_id for update;
 if not found then raise exception 'Invoice not enrolled'; end if;
 select * into previous from public.studio_invoice_events where invoice_id=i.id and command_id=request_id;
 if found then
  if previous.command<>action_name or previous.payload<>input or previous.actor_id is distinct from auth.uid() then raise exception 'Conflicting idempotency key'; end if;
  return w;
 end if;
 -- An already-approved invoice is not approved a second time, even with a fresh request ID.
 if action_name='approve' and input='{}'::jsonb and w.state in ('approved','transfer_review','open') then return w;end if;
 select role::text into role_name from public.organization_members where organization_id=i.organization_id and user_id=auth.uid() and status='active';
 if action_name='approve' and w.state='review' and input='{}'::jsonb then
  w.state:=case when w.route='native' then 'open' else 'approved' end;
 elsif action_name='report_transfer' and w.route='pixieset' and w.state='approved' then
  ref:=trim(input->>'reference');
  if ref is null or length(ref) not between 1 and 160 or input<>jsonb_build_object('reference',ref) then raise exception 'External draft reference required'; end if;
  w.external_reference:=ref; w.state:='transfer_review';
 elsif action_name='verify_transfer' and w.route='pixieset' and w.state='transfer_review' then
  if input<>jsonb_build_object('reference',w.external_reference,'amountCents',(i.total*100)::bigint,'currency',trim(i.currency)) then raise exception 'External invoice does not match approved amounts'; end if;
  w.state:='open';
 else raise exception 'Invalid workflow transition'; end if;
 update public.studio_invoice_workflows set state=w.state,external_reference=w.external_reference,updated_at=now() where invoice_id=i.id returning * into w;
 if w.state='open' then update public.invoices set status='open',sent_at=coalesce(sent_at,now()) where id=i.id and status='draft'; end if;
 insert into public.studio_invoice_events(organization_id,invoice_id,command_id,command,actor_id,actor_role,payload,resulting_state) values(i.organization_id,i.id,request_id,action_name,auth.uid(),role_name,input,w.state);
 return w;
end;$function$
;
