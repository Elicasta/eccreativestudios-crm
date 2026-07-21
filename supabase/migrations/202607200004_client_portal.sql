-- Authenticated client portal access and transactional client actions.

create or replace function public.is_portal_contact(org_id uuid, target_contact_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.client_portal_memberships p
    where p.organization_id = org_id and p.contact_id = target_contact_id and p.user_id = auth.uid() and p.status = 'active'
  );
$$;

create or replace function public.is_portal_org(org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.client_portal_memberships p
    where p.organization_id = org_id and p.user_id = auth.uid() and p.status = 'active'
  );
$$;

grant execute on function public.is_portal_contact(uuid, uuid) to authenticated;
grant execute on function public.is_portal_org(uuid) to authenticated;

create policy organizations_portal_select on public.organizations for select to authenticated using (public.is_portal_org(id));
create policy portal_memberships_self_select on public.client_portal_memberships for select to authenticated using (user_id = auth.uid());
create policy contacts_portal_select on public.contacts for select to authenticated using (public.is_portal_contact(organization_id, id) and deleted_at is null);
create policy projects_portal_select on public.projects for select to authenticated using (public.is_portal_contact(organization_id, contact_id) and deleted_at is null);
create policy proposals_portal_select on public.proposals for select to authenticated using (public.is_portal_contact(organization_id, contact_id) and deleted_at is null);
create policy proposal_items_portal_select on public.proposal_items for select to authenticated using (
  exists(select 1 from public.proposals p where p.id = proposal_id and public.is_portal_contact(p.organization_id, p.contact_id) and p.deleted_at is null)
);
create policy contracts_portal_select on public.contracts for select to authenticated using (public.is_portal_contact(organization_id, contact_id) and deleted_at is null);
create policy signatures_portal_select on public.signatures for select to authenticated using (
  exists(select 1 from public.contracts c where c.id = contract_id and public.is_portal_contact(c.organization_id, c.contact_id) and c.deleted_at is null)
);
create policy invoices_portal_select on public.invoices for select to authenticated using (public.is_portal_contact(organization_id, contact_id) and deleted_at is null);
create policy invoice_items_portal_select on public.invoice_items for select to authenticated using (
  exists(select 1 from public.invoices i where i.id = invoice_id and public.is_portal_contact(i.organization_id, i.contact_id) and i.deleted_at is null)
);
create policy payments_portal_select on public.payments for select to authenticated using (public.is_portal_contact(organization_id, contact_id));
create policy refunds_portal_select on public.refunds for select to authenticated using (
  exists(select 1 from public.payments p where p.id = payment_id and public.is_portal_contact(p.organization_id, p.contact_id))
);
create policy appointments_portal_select on public.appointments for select to authenticated using (
  contact_id is not null and public.is_portal_contact(organization_id, contact_id)
);
create policy forms_portal_select on public.forms for select to authenticated using (public.is_portal_org(organization_id) and status = 'published');
create policy form_fields_portal_select on public.form_fields for select to authenticated using (
  exists(select 1 from public.forms f where f.id = form_id and f.status = 'published' and public.is_portal_org(f.organization_id))
);
create policy form_submissions_portal_select on public.form_submissions for select to authenticated using (
  contact_id is not null and public.is_portal_contact(organization_id, contact_id)
);
create policy messages_portal_select on public.messages for select to authenticated using (
  direction <> 'internal' and public.is_portal_contact(organization_id, contact_id)
);
create policy messages_portal_insert on public.messages for insert to authenticated with check (
  direction = 'inbound' and channel = 'portal' and status = 'sent' and public.is_portal_contact(organization_id, contact_id)
);
create policy files_portal_select on public.files for select to authenticated using (
  contact_id is not null and visibility = 'client' and upload_status = 'ready' and deleted_at is null and public.is_portal_contact(organization_id, contact_id)
);
create policy notifications_self_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_self_update on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create unique index signatures_portal_signer_unique on public.signatures (contract_id, lower(signer_email));

create or replace function public.portal_accept_proposal(target_proposal_id uuid, signer_name text)
returns public.proposals language plpgsql security definer set search_path = '' as $$
declare proposal public.proposals%rowtype;
begin
  select * into proposal from public.proposals where id = target_proposal_id and deleted_at is null for update;
  if not found or not public.is_portal_contact(proposal.organization_id, proposal.contact_id) then raise exception 'proposal not found'; end if;
  if proposal.status not in ('sent','viewed') then raise exception 'proposal cannot be accepted'; end if;
  if proposal.expires_at is not null and proposal.expires_at < now() then raise exception 'proposal has expired'; end if;
  update public.proposals set status = 'accepted', accepted_at = now(), accepted_by_name = trim(signer_name) where id = proposal.id returning * into proposal;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary)
  values (proposal.organization_id, auth.uid(), proposal.contact_id, 'proposal', proposal.id, 'proposal.accepted', concat(proposal.number, ' accepted by client'));
  insert into public.automation_runs(organization_id, automation_id, entity_type, entity_id, deduplication_key)
  select proposal.organization_id, a.id, 'contact', proposal.contact_id, concat('proposal:', proposal.id, ':accepted:', a.id)
  from public.automations a where a.organization_id = proposal.organization_id and a.enabled and not a.test_mode and a.trigger_type = 'proposal.accepted'
  on conflict (organization_id, deduplication_key) do nothing;
  return proposal;
end;
$$;
grant execute on function public.portal_accept_proposal(uuid, text) to authenticated;

create or replace function public.portal_sign_contract(
  target_contract_id uuid, signer_name text, signature_value text, signer_ip inet default null, signer_user_agent text default null
) returns public.contracts language plpgsql security definer set search_path = '' as $$
declare contract public.contracts%rowtype; signer_email text;
begin
  select * into contract from public.contracts where id = target_contract_id and deleted_at is null for update;
  if not found or not public.is_portal_contact(contract.organization_id, contract.contact_id) then raise exception 'contract not found'; end if;
  if contract.status not in ('sent','viewed') then raise exception 'contract cannot be signed'; end if;
  if contract.expires_at is not null and contract.expires_at < now() then raise exception 'contract has expired'; end if;
  select email into signer_email from auth.users where id = auth.uid();
  if signer_email is null or length(trim(signer_name)) < 2 or length(trim(signature_value)) < 2 then raise exception 'signature is incomplete'; end if;
  insert into public.signatures(organization_id, contract_id, signer_name, signer_email, signature_data, ip_address, user_agent, audit_data)
  values (contract.organization_id, contract.id, trim(signer_name), signer_email, trim(signature_value), signer_ip, left(signer_user_agent, 1000), jsonb_build_object('authUserId', auth.uid(), 'contractVersion', contract.version))
  on conflict do nothing;
  update public.contracts set status = 'accepted', signed_at = now() where id = contract.id returning * into contract;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, project_id, entity_type, entity_id, action, summary)
  values (contract.organization_id, auth.uid(), contract.contact_id, contract.project_id, 'contract', contract.id, 'contract.signed', concat(contract.number, ' signed by client'));
  insert into public.automation_runs(organization_id, automation_id, entity_type, entity_id, deduplication_key)
  select contract.organization_id, a.id, 'contact', contract.contact_id, concat('contract:', contract.id, ':signed:', a.id)
  from public.automations a where a.organization_id = contract.organization_id and a.enabled and not a.test_mode and a.trigger_type = 'contract.signed'
  on conflict (organization_id, deduplication_key) do nothing;
  return contract;
end;
$$;
grant execute on function public.portal_sign_contract(uuid, text, text, inet, text) to authenticated;

create or replace function public.portal_submit_form(target_form_id uuid, target_project_id uuid, submission_key text, answers jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare portal public.client_portal_memberships%rowtype; target_form public.forms%rowtype; submission_id uuid;
begin
  select * into portal from public.client_portal_memberships where user_id = auth.uid() and status = 'active' order by created_at limit 1;
  if not found then raise exception 'portal membership not found'; end if;
  select * into target_form from public.forms where id = target_form_id and organization_id = portal.organization_id and status = 'published';
  if not found then raise exception 'form not found'; end if;
  if target_project_id is not null and not exists(select 1 from public.projects where id = target_project_id and contact_id = portal.contact_id and organization_id = portal.organization_id) then raise exception 'project not found'; end if;
  insert into public.form_submissions(organization_id, form_id, contact_id, project_id, status, values, idempotency_key, submitted_at)
  values (portal.organization_id, target_form.id, portal.contact_id, target_project_id, 'submitted', answers, submission_key, now())
  on conflict (organization_id, idempotency_key) do update set values = excluded.values, status = 'submitted', submitted_at = coalesce(public.form_submissions.submitted_at, now())
  returning id into submission_id;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, project_id, entity_type, entity_id, action, summary)
  values (portal.organization_id, auth.uid(), portal.contact_id, target_project_id, 'form_submission', submission_id, 'form.completed', concat(target_form.name, ' completed'));
  return submission_id;
end;
$$;
grant execute on function public.portal_submit_form(uuid, uuid, text, jsonb) to authenticated;

create or replace function public.portal_update_contact(first_name_value text, last_name_value text, phone_value text, preferences_value jsonb)
returns public.contacts language plpgsql security definer set search_path = '' as $$
declare portal public.client_portal_memberships%rowtype; updated_contact public.contacts%rowtype;
begin
  select * into portal from public.client_portal_memberships where user_id = auth.uid() and status = 'active' order by created_at limit 1;
  if not found then raise exception 'portal membership not found'; end if;
  update public.contacts set first_name = trim(first_name_value), last_name = nullif(trim(last_name_value), ''), phone = nullif(trim(phone_value), ''), preferences = coalesce(preferences_value, '{}'::jsonb)
  where id = portal.contact_id and organization_id = portal.organization_id returning * into updated_contact;
  return updated_contact;
end;
$$;
grant execute on function public.portal_update_contact(text, text, text, jsonb) to authenticated;
