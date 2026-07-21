-- Atomic staff workflows for document numbering and lifecycle transitions.

create table public.document_counters (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  document_type text not null check (document_type in ('proposal','contract','invoice')),
  next_value bigint not null default 1001,
  primary key (organization_id, document_type)
);
alter table public.document_counters enable row level security;

create or replace function public.next_document_number(org_id uuid, kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare number_value bigint; prefix text;
begin
  if not public.has_org_role(org_id, array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'permission denied'; end if;
  if kind not in ('proposal','contract','invoice') then raise exception 'invalid document type'; end if;
  insert into public.document_counters(organization_id, document_type, next_value) values (org_id, kind, 1002)
  on conflict (organization_id, document_type) do update set next_value = public.document_counters.next_value + 1
  returning next_value - 1 into number_value;
  prefix := case kind when 'proposal' then 'QUO' when 'contract' then 'CON' else 'INV' end;
  return concat(prefix, '-', number_value);
end;
$$;
grant execute on function public.next_document_number(uuid, text) to authenticated;

create or replace function public.staff_create_proposal(
  org_id uuid, target_contact_id uuid, target_opportunity_id uuid, proposal_title text,
  item_name text, item_description text, quantity_value numeric, unit_price_value numeric, expiration_days integer default 14
) returns uuid language plpgsql security definer set search_path = '' as $$
declare proposal_id uuid; proposal_number text; item_total numeric;
begin
  if not public.has_org_role(org_id, array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'permission denied'; end if;
  if not exists(select 1 from public.contacts where id = target_contact_id and organization_id = org_id and deleted_at is null) then raise exception 'contact not found'; end if;
  if target_opportunity_id is not null and not exists(select 1 from public.opportunities where id = target_opportunity_id and contact_id = target_contact_id and organization_id = org_id and deleted_at is null) then raise exception 'opportunity not found'; end if;
  if quantity_value <= 0 or unit_price_value < 0 then raise exception 'invalid line item'; end if;
  proposal_number := public.next_document_number(org_id, 'proposal');
  item_total := round(quantity_value * unit_price_value, 2);
  insert into public.proposals(organization_id, contact_id, opportunity_id, number, title, currency, subtotal, total, terms, expires_at, created_by)
  select org_id, target_contact_id, target_opportunity_id, proposal_number, trim(proposal_title), o.currency, item_total, item_total,
    'Pricing and availability are reserved until the expiration date. Additional work requires written approval.', now() + make_interval(days => greatest(1, least(expiration_days, 90))), auth.uid()
  from public.organizations o where o.id = org_id returning id into proposal_id;
  insert into public.proposal_items(organization_id, proposal_id, name, description, quantity, unit_price, position)
  values (org_id, proposal_id, trim(item_name), nullif(trim(item_description), ''), quantity_value, unit_price_value, 0);
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary)
  values (org_id, auth.uid(), target_contact_id, 'proposal', proposal_id, 'proposal.created', concat(proposal_number, ' created'));
  return proposal_id;
end;
$$;
grant execute on function public.staff_create_proposal(uuid, uuid, uuid, text, text, text, numeric, numeric, integer) to authenticated;

create or replace function public.staff_send_proposal(target_proposal_id uuid)
returns public.proposals language plpgsql security definer set search_path = '' as $$
declare proposal public.proposals%rowtype;
begin
  select * into proposal from public.proposals where id = target_proposal_id and deleted_at is null for update;
  if not found or not public.has_org_role(proposal.organization_id, array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'proposal not found'; end if;
  if proposal.status not in ('draft','sent') then raise exception 'proposal cannot be sent'; end if;
  if proposal.status = 'draft' then
    update public.proposals set status = 'sent', sent_at = now() where id = proposal.id returning * into proposal;
    insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary)
    values (proposal.organization_id, auth.uid(), proposal.contact_id, 'proposal', proposal.id, 'proposal.sent', concat(proposal.number, ' sent'));
  end if;
  return proposal;
end;
$$;
grant execute on function public.staff_send_proposal(uuid) to authenticated;

create or replace function public.staff_create_contract(target_proposal_id uuid, contract_title text, contract_content jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare proposal public.proposals%rowtype; contract_id uuid; contract_number text;
begin
  select * into proposal from public.proposals where id = target_proposal_id and deleted_at is null for update;
  if not found or not public.has_org_role(proposal.organization_id, array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'proposal not found'; end if;
  if proposal.status <> 'accepted' then raise exception 'proposal must be accepted first'; end if;
  if exists(select 1 from public.contracts where proposal_id = proposal.id and deleted_at is null) then raise exception 'a contract already exists for this proposal'; end if;
  contract_number := public.next_document_number(proposal.organization_id, 'contract');
  insert into public.contracts(organization_id, contact_id, proposal_id, number, title, content, expires_at, created_by)
  values (proposal.organization_id, proposal.contact_id, proposal.id, contract_number, trim(contract_title), contract_content, now() + interval '14 days', auth.uid())
  returning id into contract_id;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary)
  values (proposal.organization_id, auth.uid(), proposal.contact_id, 'contract', contract_id, 'contract.created', concat(contract_number, ' created'));
  return contract_id;
end;
$$;
grant execute on function public.staff_create_contract(uuid, text, jsonb) to authenticated;

create or replace function public.staff_send_contract(target_contract_id uuid)
returns public.contracts language plpgsql security definer set search_path = '' as $$
declare contract public.contracts%rowtype;
begin
  select * into contract from public.contracts where id = target_contract_id and deleted_at is null for update;
  if not found or not public.has_org_role(contract.organization_id, array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'contract not found'; end if;
  if contract.status not in ('draft','sent') then raise exception 'contract cannot be sent'; end if;
  if contract.status = 'draft' then
    update public.contracts set status = 'sent', sent_at = now() where id = contract.id returning * into contract;
    insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary)
    values (contract.organization_id, auth.uid(), contract.contact_id, 'contract', contract.id, 'contract.sent', concat(contract.number, ' sent'));
  end if;
  return contract;
end;
$$;
grant execute on function public.staff_send_contract(uuid) to authenticated;

create or replace function public.staff_create_invoice(
  target_contract_id uuid, invoice_kind text, item_name text, item_description text, quantity_value numeric, unit_price_value numeric, due_days integer default 7
) returns uuid language plpgsql security definer set search_path = '' as $$
declare contract public.contracts%rowtype; proposal public.proposals%rowtype; invoice_id uuid; invoice_number text; item_total numeric;
begin
  select * into contract from public.contracts where id = target_contract_id and deleted_at is null for update;
  if not found or not public.has_org_role(contract.organization_id, array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'contract not found'; end if;
  if contract.status <> 'accepted' then raise exception 'contract must be signed first'; end if;
  if invoice_kind not in ('deposit','installment','final','full') or quantity_value <= 0 or unit_price_value < 0 then raise exception 'invalid invoice'; end if;
  select * into proposal from public.proposals where id = contract.proposal_id;
  invoice_number := public.next_document_number(contract.organization_id, 'invoice');
  item_total := round(quantity_value * unit_price_value, 2);
  insert into public.invoices(organization_id, contact_id, proposal_id, contract_id, number, kind, currency, subtotal, total, due_at, created_by)
  values (contract.organization_id, contract.contact_id, contract.proposal_id, contract.id, invoice_number, invoice_kind, proposal.currency, item_total, item_total, now() + make_interval(days => greatest(1, least(due_days, 90))), auth.uid())
  returning id into invoice_id;
  insert into public.invoice_items(organization_id, invoice_id, name, description, quantity, unit_price, position)
  values (contract.organization_id, invoice_id, trim(item_name), nullif(trim(item_description), ''), quantity_value, unit_price_value, 0);
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, entity_type, entity_id, action, summary)
  values (contract.organization_id, auth.uid(), contract.contact_id, 'invoice', invoice_id, 'invoice.created', concat(invoice_number, ' created'));
  return invoice_id;
end;
$$;
grant execute on function public.staff_create_invoice(uuid, text, text, text, numeric, numeric, integer) to authenticated;

create or replace function public.staff_send_invoice(target_invoice_id uuid)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare invoice public.invoices%rowtype;
begin
  select * into invoice from public.invoices where id = target_invoice_id and deleted_at is null for update;
  if not found or not public.has_org_role(invoice.organization_id, array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'invoice not found'; end if;
  if invoice.status not in ('draft','open') then raise exception 'invoice cannot be sent'; end if;
  if invoice.status = 'draft' then
    update public.invoices set status = 'open', sent_at = now() where id = invoice.id returning * into invoice;
    insert into public.activity_logs(organization_id, actor_user_id, contact_id, project_id, entity_type, entity_id, action, summary)
    values (invoice.organization_id, auth.uid(), invoice.contact_id, invoice.project_id, 'invoice', invoice.id, 'invoice.sent', concat(invoice.number, ' sent'));
  end if;
  return invoice;
end;
$$;
grant execute on function public.staff_send_invoice(uuid) to authenticated;

create unique index projects_opportunity_unique on public.projects(organization_id, opportunity_id) where opportunity_id is not null and deleted_at is null;

create or replace function public.staff_create_project(target_opportunity_id uuid, project_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare opportunity public.opportunities%rowtype; project_id uuid;
begin
  select * into opportunity from public.opportunities where id = target_opportunity_id and deleted_at is null;
  if not found or not public.has_org_role(opportunity.organization_id, array['owner','admin','manager','staff']::public.app_role[]) then raise exception 'opportunity not found'; end if;
  insert into public.projects(organization_id, contact_id, opportunity_id, owner_id, name, status)
  values (opportunity.organization_id, opportunity.contact_id, opportunity.id, auth.uid(), trim(project_name), 'onboarding')
  on conflict (organization_id, opportunity_id) where opportunity_id is not null and deleted_at is null do update set updated_at = now()
  returning id into project_id;
  update public.contacts set kind = 'client' where id = opportunity.contact_id;
  return project_id;
end;
$$;
grant execute on function public.staff_create_project(uuid, text) to authenticated;
