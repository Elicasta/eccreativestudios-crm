-- EC Creative Studios CRM foundation
-- PostgreSQL 15 / Supabase. All business data is tenant-scoped by organization_id.

create extension if not exists pgcrypto;
create extension if not exists btree_gist;

create type public.app_role as enum ('owner', 'admin', 'manager', 'staff', 'contractor', 'client');
create type public.member_status as enum ('invited', 'active', 'suspended');
create type public.contact_kind as enum ('lead', 'client', 'archived');
create type public.document_status as enum ('draft', 'sent', 'viewed', 'accepted', 'declined', 'void');
create type public.invoice_status as enum ('draft', 'open', 'partially_paid', 'paid', 'past_due', 'void', 'refunded');
create type public.payment_status as enum ('pending', 'succeeded', 'failed', 'refunded', 'partially_refunded');
create type public.task_status as enum ('todo', 'in_progress', 'blocked', 'done', 'cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  avatar_url text,
  phone text,
  timezone text not null default 'America/New_York',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  timezone text not null default 'America/New_York',
  currency char(3) not null default 'USD',
  locale text not null default 'en-US',
  sender_name text,
  sender_email text,
  branding jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null default 'staff',
  status public.member_status not null default 'invited',
  invited_by uuid references auth.users(id) on delete set null,
  invited_at timestamptz,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table public.lead_sources (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, slug text not null, is_active boolean not null default true, created_at timestamptz not null default now(),
  unique (organization_id, slug)
);

create table public.companies (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, website text, phone text, email text, address jsonb not null default '{}'::jsonb,
  notes text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);

create table public.contacts (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null, kind public.contact_kind not null default 'lead',
  first_name text not null, last_name text, email text, phone text, preferred_name text, pronouns text,
  lead_source_id uuid references public.lead_sources(id) on delete set null, owner_id uuid references auth.users(id) on delete set null,
  preferences jsonb not null default '{}'::jsonb, marketing_consent boolean not null default false,
  last_contact_at timestamptz, next_follow_up_at timestamptz, lifetime_value numeric(12,2) not null default 0 check (lifetime_value >= 0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz, deleted_at timestamptz
);
create unique index contacts_org_email_unique on public.contacts (organization_id, lower(email)) where email is not null and deleted_at is null;
create index contacts_org_search_idx on public.contacts (organization_id, lower(last_name), lower(first_name));
create index contacts_follow_up_idx on public.contacts (organization_id, next_follow_up_at) where deleted_at is null;

create table public.tags (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, color text, created_at timestamptz not null default now(), unique (organization_id, name)
);
create table public.contact_tags (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade, tag_id uuid not null references public.tags(id) on delete cascade,
  created_at timestamptz not null default now(), primary key (contact_id, tag_id)
);

create table public.pipelines (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, is_default boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index one_default_pipeline_per_org on public.pipelines (organization_id) where is_default;

create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  pipeline_id uuid not null references public.pipelines(id) on delete cascade, name text not null, slug text not null,
  position integer not null check (position >= 0), probability smallint not null default 0 check (probability between 0 and 100),
  is_closed boolean not null default false, is_won boolean not null default false, color text, created_at timestamptz not null default now(),
  unique (pipeline_id, slug), unique (pipeline_id, position)
);

create table public.opportunities (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete restrict, pipeline_id uuid not null references public.pipelines(id) on delete restrict,
  stage_id uuid not null references public.pipeline_stages(id) on delete restrict, owner_id uuid references auth.users(id) on delete set null,
  title text not null, service_interest text, value numeric(12,2) not null default 0 check (value >= 0), probability smallint check (probability between 0 and 100),
  expected_close_date date, last_stage_changed_at timestamptz not null default now(), lost_reason text, source_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), closed_at timestamptz, deleted_at timestamptz
);
create index opportunities_pipeline_idx on public.opportunities (organization_id, pipeline_id, stage_id, updated_at desc) where deleted_at is null;

create table public.services (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, description text, duration_minutes integer check (duration_minutes > 0), base_price numeric(12,2) check (base_price >= 0),
  is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.packages (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null, name text not null, description text, price numeric(12,2) not null default 0 check (price >= 0),
  tax_behavior text not null default 'exclusive' check (tax_behavior in ('exclusive','inclusive','exempt')),
  is_active boolean not null default true, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete restrict, opportunity_id uuid references public.opportunities(id) on delete set null,
  service_id uuid references public.services(id) on delete set null, owner_id uuid references auth.users(id) on delete set null,
  name text not null, status text not null default 'onboarding', start_at timestamptz, end_at timestamptz, timezone text not null default 'America/New_York',
  location jsonb not null default '{}'::jsonb, client_checklist jsonb not null default '[]'::jsonb, internal_checklist jsonb not null default '[]'::jsonb,
  budget numeric(12,2), expenses numeric(12,2) not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), completed_at timestamptz, deleted_at timestamptz
);
create index projects_schedule_idx on public.projects (organization_id, start_at) where deleted_at is null;
create table public.project_members (
  organization_id uuid not null references public.organizations(id) on delete cascade, project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, role text, created_at timestamptz not null default now(), primary key (project_id, user_id)
);

create table public.proposals (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete restrict, opportunity_id uuid references public.opportunities(id) on delete set null,
  number text not null, title text not null, status public.document_status not null default 'draft', version integer not null default 1,
  currency char(3) not null default 'USD', subtotal numeric(12,2) not null default 0, discount_total numeric(12,2) not null default 0,
  tax_total numeric(12,2) not null default 0, total numeric(12,2) not null default 0, terms text, expires_at timestamptz,
  accepted_at timestamptz, accepted_by_name text, public_token_hash text, created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), sent_at timestamptz, deleted_at timestamptz,
  unique (organization_id, number), check (total >= 0)
);
create table public.proposal_items (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  proposal_id uuid not null references public.proposals(id) on delete cascade, package_id uuid references public.packages(id) on delete set null,
  name text not null, description text, quantity numeric(10,2) not null default 1 check (quantity > 0), unit_price numeric(12,2) not null default 0,
  is_optional boolean not null default false, is_selected boolean not null default true, position integer not null default 0, created_at timestamptz not null default now()
);

create table public.contracts (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete restrict, project_id uuid references public.projects(id) on delete set null,
  proposal_id uuid references public.proposals(id) on delete set null, number text not null, title text not null,
  status public.document_status not null default 'draft', version integer not null default 1, content jsonb not null default '[]'::jsonb,
  public_token_hash text, expires_at timestamptz, created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), sent_at timestamptz, signed_at timestamptz, voided_at timestamptz, deleted_at timestamptz,
  unique (organization_id, number)
);
create table public.signatures (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  contract_id uuid not null references public.contracts(id) on delete cascade, signer_name text not null, signer_email text not null,
  signature_data text not null, initials text, ip_address inet, user_agent text, signed_at timestamptz not null default now(), audit_data jsonb not null default '{}'::jsonb
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete restrict, project_id uuid references public.projects(id) on delete set null,
  proposal_id uuid references public.proposals(id) on delete set null, contract_id uuid references public.contracts(id) on delete set null,
  number text not null, status public.invoice_status not null default 'draft', kind text not null default 'full' check (kind in ('deposit','installment','final','full')),
  currency char(3) not null default 'USD', subtotal numeric(12,2) not null default 0, discount_total numeric(12,2) not null default 0,
  tax_total numeric(12,2) not null default 0, total numeric(12,2) not null default 0, amount_paid numeric(12,2) not null default 0,
  balance_due numeric(12,2) generated always as (greatest(total - amount_paid, 0)) stored, due_at timestamptz, memo text,
  stripe_invoice_id text unique, stripe_payment_link_id text, created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), sent_at timestamptz, paid_at timestamptz, voided_at timestamptz, deleted_at timestamptz,
  unique (organization_id, number), check (subtotal >= 0 and total >= 0 and amount_paid >= 0 and amount_paid <= total)
);
create index invoices_due_idx on public.invoices (organization_id, due_at) where status in ('open','partially_paid','past_due');
create table public.invoice_items (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade, name text not null, description text,
  quantity numeric(10,2) not null default 1 check (quantity > 0), unit_price numeric(12,2) not null default 0,
  tax_rate numeric(6,4) not null default 0, position integer not null default 0, created_at timestamptz not null default now()
);
create table public.payments (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete restrict, contact_id uuid not null references public.contacts(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0), currency char(3) not null default 'USD', status public.payment_status not null default 'pending',
  method text, stripe_payment_intent_id text unique, stripe_charge_id text unique, external_reference text, recorded_by uuid references auth.users(id) on delete set null,
  received_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.refunds (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete restrict, amount numeric(12,2) not null check (amount > 0), reason text,
  stripe_refund_id text unique, status text not null default 'pending', created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), processed_at timestamptz
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null, project_id uuid references public.projects(id) on delete cascade,
  assigned_user_id uuid references auth.users(id) on delete set null, type text not null, title text not null,
  starts_at timestamptz not null, ends_at timestamptz not null, timezone text not null default 'America/New_York', status text not null default 'scheduled',
  location jsonb not null default '{}'::jsonb, cancellation_reason text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  exclude using gist (assigned_user_id with =, tstzrange(starts_at, ends_at, '[)') with &&) where (assigned_user_id is not null and status = 'scheduled')
);
create table public.availability_rules (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade, weekday smallint check (weekday between 0 and 6), starts_at time, ends_at time,
  valid_from date, valid_until date, timezone text not null default 'America/New_York', is_blocked boolean not null default false,
  specific_date date, buffer_before_minutes integer not null default 0, buffer_after_minutes integer not null default 0,
  created_at timestamptz not null default now(), check (specific_date is not null or weekday is not null)
);

create table public.task_templates (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, service_id uuid references public.services(id) on delete set null, definition jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.tasks (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade, contact_id uuid references public.contacts(id) on delete cascade,
  parent_task_id uuid references public.tasks(id) on delete cascade, title text not null, description text, status public.task_status not null default 'todo',
  priority smallint not null default 2 check (priority between 0 and 4), assignee_id uuid references auth.users(id) on delete set null,
  due_at timestamptz, completed_at timestamptz, recurrence_rule text, position integer not null default 0,
  automation_run_id uuid, automation_step_id uuid,
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  unique (automation_run_id, automation_step_id)
);
create index tasks_due_idx on public.tasks (organization_id, status, due_at) where deleted_at is null;
create table public.task_dependencies (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade, depends_on_task_id uuid not null references public.tasks(id) on delete cascade,
  created_at timestamptz not null default now(), primary key (task_id, depends_on_task_id), check (task_id <> depends_on_task_id)
);

create table public.forms (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null, name text not null, slug text not null, type text not null default 'questionnaire',
  status text not null default 'draft', confirmation_message text, redirect_url text, settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (organization_id, slug)
);
create table public.form_fields (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  form_id uuid not null references public.forms(id) on delete cascade, key text not null, label text not null, type text not null,
  required boolean not null default false, position integer not null default 0, options jsonb not null default '[]'::jsonb,
  validation jsonb not null default '{}'::jsonb, conditional_logic jsonb not null default '{}'::jsonb, unique (form_id, key)
);
create table public.form_submissions (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  form_id uuid not null references public.forms(id) on delete restrict, contact_id uuid references public.contacts(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null, status text not null default 'submitted', values jsonb not null default '{}'::jsonb,
  idempotency_key text, submitted_at timestamptz, updated_at timestamptz not null default now(), created_at timestamptz not null default now(),
  unique (organization_id, idempotency_key)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade, project_id uuid references public.projects(id) on delete set null,
  direction text not null check (direction in ('inbound','outbound','internal')), channel text not null default 'email', status text not null default 'draft',
  subject text, body_text text, body_html text, from_address text, to_addresses text[] not null default '{}', reply_to_message_id uuid references public.messages(id) on delete set null,
  provider_message_id text unique, idempotency_key text, scheduled_for timestamptz, sent_at timestamptz, delivered_at timestamptz, failed_at timestamptz, failure_reason text,
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create unique index messages_idempotency_unique on public.messages (organization_id, idempotency_key) where idempotency_key is not null;
create table public.email_templates (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, subject text not null, body_html text not null, body_text text, category text, is_marketing boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.email_events (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  message_id uuid references public.messages(id) on delete cascade, provider_event_id text unique, event_type text not null,
  payload jsonb not null default '{}'::jsonb, occurred_at timestamptz not null default now()
);

create table public.automations (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, trigger_type text not null, conditions jsonb not null default '[]'::jsonb, enabled boolean not null default false,
  test_mode boolean not null default true, version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.automation_steps (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  automation_id uuid not null references public.automations(id) on delete cascade, position integer not null, action_type text not null,
  delay_seconds integer not null default 0 check (delay_seconds >= 0), config jsonb not null default '{}'::jsonb, unique (automation_id, position)
);
create table public.automation_runs (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  automation_id uuid not null references public.automations(id) on delete cascade, entity_type text not null, entity_id uuid,
  deduplication_key text not null, status text not null default 'pending', current_step integer not null default 0, attempts integer not null default 0,
  run_after timestamptz not null default now(), locked_at timestamptz, locked_by text, last_error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), completed_at timestamptz,
  unique (organization_id, deduplication_key)
);
create index automation_run_queue_idx on public.automation_runs (run_after, status) where status in ('pending','retry');
alter table public.tasks add constraint tasks_automation_run_fk foreign key (automation_run_id) references public.automation_runs(id) on delete set null;
alter table public.tasks add constraint tasks_automation_step_fk foreign key (automation_step_id) references public.automation_steps(id) on delete set null;

create table public.files (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade, project_id uuid references public.projects(id) on delete cascade,
  uploaded_by uuid references auth.users(id) on delete set null, bucket text not null, object_path text not null, original_name text not null,
  mime_type text not null, size_bytes bigint not null check (size_bytes between 1 and 52428800), category text not null default 'document',
  visibility text not null default 'private' check (visibility in ('private','client')), checksum text, version integer not null default 1,
  upload_status text not null default 'pending' check (upload_status in ('pending','ready','failed')),
  created_at timestamptz not null default now(), deleted_at timestamptz, unique (bucket, object_path)
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, type text not null, title text not null, body text, action_url text,
  data jsonb not null default '{}'::jsonb, read_at timestamptz, created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, endpoint text not null, p256dh text not null, auth_key text not null,
  user_agent text, created_at timestamptz not null default now(), last_seen_at timestamptz not null default now(), unique (user_id, endpoint)
);

create table public.activity_logs (
  id bigint generated always as identity primary key, organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null, contact_id uuid references public.contacts(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null, entity_type text not null, entity_id uuid, action text not null,
  summary text not null, metadata jsonb not null default '{}'::jsonb, ip_address inet, created_at timestamptz not null default now()
);
create index activity_org_idx on public.activity_logs (organization_id, created_at desc);

create table public.custom_fields (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  entity_type text not null, key text not null, label text not null, field_type text not null, options jsonb not null default '[]'::jsonb,
  required boolean not null default false, position integer not null default 0, created_at timestamptz not null default now(), unique (organization_id, entity_type, key)
);
create table public.custom_field_values (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  custom_field_id uuid not null references public.custom_fields(id) on delete cascade, entity_id uuid not null, value jsonb not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (custom_field_id, entity_id)
);

create table public.client_portal_memberships (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, contact_id uuid not null references public.contacts(id) on delete cascade,
  status public.member_status not null default 'invited', created_at timestamptz not null default now(), primary key (organization_id, user_id, contact_id)
);
create table public.webhook_events (
  id uuid primary key default gen_random_uuid(), provider text not null, provider_event_id text not null, event_type text not null,
  organization_id uuid references public.organizations(id) on delete set null, payload jsonb not null, status text not null default 'received',
  attempts integer not null default 0, last_error text, received_at timestamptz not null default now(), processed_at timestamptz,
  unique (provider, provider_event_id)
);
create table public.idempotency_keys (
  key text primary key, organization_id uuid references public.organizations(id) on delete cascade, scope text not null,
  request_hash text, response_status integer, response_body jsonb, locked_at timestamptz not null default now(), expires_at timestamptz not null default (now() + interval '24 hours')
);
create table public.api_rate_limits (
  bucket_key text primary key, request_count integer not null default 0, resets_at timestamptz not null, updated_at timestamptz not null default now()
);

create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

do $$
declare table_name text;
begin
  foreach table_name in array array['profiles','organizations','organization_members','companies','contacts','pipelines','opportunities','services','packages','projects','proposals','contracts','invoices','payments','appointments','task_templates','tasks','forms','form_submissions','email_templates','automations','automation_runs','custom_field_values']
  loop execute format('create trigger set_%I_updated_at before update on public.%I for each row execute function public.set_updated_at()', table_name, table_name); end loop;
end $$;

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', '')) on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.is_org_member(org_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.organization_members m where m.organization_id = org_id and m.user_id = auth.uid() and m.status = 'active');
$$;
create or replace function public.has_org_role(org_id uuid, allowed public.app_role[]) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.organization_members m where m.organization_id = org_id and m.user_id = auth.uid() and m.status = 'active' and m.role = any(allowed));
$$;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.has_org_role(uuid, public.app_role[]) to authenticated;

create or replace function public.create_organization(org_name text, org_slug text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare created_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if length(trim(org_name)) < 1 or org_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then raise exception 'invalid organization'; end if;
  insert into public.organizations(name, slug) values (trim(org_name), org_slug) returning id into created_id;
  insert into public.organization_members(organization_id, user_id, role, status, joined_at) values (created_id, auth.uid(), 'owner', 'active', now());
  insert into public.pipelines(organization_id, name, is_default) values (created_id, 'Client lifecycle', true);
  insert into public.pipeline_stages(organization_id, pipeline_id, name, slug, position, probability, is_closed, is_won)
  select created_id, p.id, v.name, v.slug, v.position, v.probability, v.is_closed, v.is_won
  from public.pipelines p cross join (values
    ('New inquiry','new-inquiry',0,10,false,false), ('Contacted','contacted',1,20,false,false),
    ('Qualified','qualified',2,35,false,false), ('Consultation scheduled','consultation',3,45,false,false),
    ('Proposal sent','proposal-sent',4,60,false,false), ('Follow-up','follow-up',5,65,false,false),
    ('Contract sent','contract-sent',6,80,false,false), ('Deposit pending','deposit-pending',7,90,false,false),
    ('Booked','booked',8,100,true,true), ('Lost','lost',9,0,true,false), ('Archived','archived',10,0,true,false)
  ) as v(name,slug,position,probability,is_closed,is_won)
  where p.organization_id = created_id and p.is_default;
  insert into public.lead_sources(organization_id, name, slug) values (created_id, 'Website', 'website'), (created_id, 'Referral', 'referral'), (created_id, 'Instagram', 'instagram');
  return created_id;
end;
$$;
grant execute on function public.create_organization(text, text) to authenticated;

-- RLS: direct tenant-scoped tables all use the same membership boundary.
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'lead_sources','companies','contacts','tags','contact_tags','pipelines','pipeline_stages','opportunities','services','packages',
    'projects','project_members','proposals','proposal_items','contracts','signatures','invoices','invoice_items','payments','refunds',
    'appointments','availability_rules','task_templates','tasks','task_dependencies','forms','form_fields','form_submissions','messages',
    'email_templates','email_events','automations','automation_steps','automation_runs','files','notifications','activity_logs',
    'custom_fields','custom_field_values','client_portal_memberships','push_subscriptions'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('create policy %I_member_select on public.%I for select to authenticated using (public.has_org_role(organization_id, array[''owner'',''admin'',''manager'',''staff'']::public.app_role[]))', table_name, table_name);
    execute format('create policy %I_staff_insert on public.%I for insert to authenticated with check (public.has_org_role(organization_id, array[''owner'',''admin'',''manager'',''staff'']::public.app_role[]))', table_name, table_name);
    execute format('create policy %I_staff_update on public.%I for update to authenticated using (public.has_org_role(organization_id, array[''owner'',''admin'',''manager'',''staff'']::public.app_role[])) with check (public.has_org_role(organization_id, array[''owner'',''admin'',''manager'',''staff'']::public.app_role[]))', table_name, table_name);
    execute format('create policy %I_admin_delete on public.%I for delete to authenticated using (public.has_org_role(organization_id, array[''owner'',''admin'']::public.app_role[]))', table_name, table_name);
  end loop;
end $$;

alter table public.profiles enable row level security;
create policy profiles_self_select on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_self_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

alter table public.organizations enable row level security;
create policy organizations_member_select on public.organizations for select to authenticated using (public.is_org_member(id));
create policy organizations_admin_update on public.organizations for update to authenticated using (public.has_org_role(id, array['owner','admin']::public.app_role[]));

alter table public.organization_members enable row level security;
create policy organization_members_member_select on public.organization_members for select to authenticated using (public.is_org_member(organization_id));
create policy organization_members_admin_insert on public.organization_members for insert to authenticated with check (public.has_org_role(organization_id, array['owner','admin']::public.app_role[]));
create policy organization_members_admin_update on public.organization_members for update to authenticated using (public.has_org_role(organization_id, array['owner','admin']::public.app_role[]));
create policy organization_members_admin_delete on public.organization_members for delete to authenticated using (public.has_org_role(organization_id, array['owner','admin']::public.app_role[]));

alter table public.webhook_events enable row level security;
alter table public.idempotency_keys enable row level security;
alter table public.api_rate_limits enable row level security;

-- Realtime is deliberately scoped to operational tables; RLS still applies.
alter publication supabase_realtime add table public.contacts, public.opportunities, public.projects, public.tasks, public.messages, public.notifications;

-- Private object storage. Paths must begin with the organization UUID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('crm-private', 'crm-private', false, 52428800, array['application/pdf','image/jpeg','image/png','image/webp','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy storage_org_select on storage.objects for select to authenticated
using (bucket_id = 'crm-private' and public.is_org_member((storage.foldername(name))[1]::uuid));
create policy storage_org_insert on storage.objects for insert to authenticated
with check (bucket_id = 'crm-private' and public.has_org_role((storage.foldername(name))[1]::uuid, array['owner','admin','manager','staff']::public.app_role[]));
create policy storage_org_update on storage.objects for update to authenticated
using (bucket_id = 'crm-private' and public.has_org_role((storage.foldername(name))[1]::uuid, array['owner','admin','manager','staff']::public.app_role[]));
create policy storage_org_delete on storage.objects for delete to authenticated
using (bucket_id = 'crm-private' and public.has_org_role((storage.foldername(name))[1]::uuid, array['owner','admin']::public.app_role[]));

comment on table public.webhook_events is 'Service-role only. Unique provider event IDs provide webhook idempotency.';
comment on table public.idempotency_keys is 'Service-role only. API request deduplication with bounded expiry.';
