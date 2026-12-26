-- Session prep, photoshoot briefs, portfolio library, and pull-based local AI jobs.
-- Every table is tenant-scoped by organization_id. Worker tokens never receive table grants.

create extension if not exists vector;

create table public.session_prep_states (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  unlock_override text check (unlock_override in ('unlocked', 'locked')),
  unlocked_at timestamptz,
  unlock_email_sent_at timestamptz,
  pinterest_url text,
  notes jsonb not null default '{}'::jsonb,
  status text not null default 'locked' check (status in ('locked', 'unlocked', 'collecting', 'generating', 'in_review', 'published')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id)
);
create index session_prep_states_org_idx on public.session_prep_states (organization_id, status);

create table public.session_prep_inspo (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete cascade,
  position integer not null default 0,
  caption text,
  analysis jsonb not null default '{}'::jsonb,
  embedding vector,
  created_at timestamptz not null default now(),
  unique (file_id)
);
create index session_prep_inspo_project_idx on public.session_prep_inspo (organization_id, project_id, position);

create table public.photoshoot_briefs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'in_review', 'published')),
  version integer not null default 1,
  thank_you text,
  published_at timestamptz,
  published_by uuid references auth.users(id) on delete set null,
  publish_email_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id)
);

create table public.photoshoot_brief_sections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brief_id uuid not null references public.photoshoot_briefs(id) on delete cascade,
  section_key text not null check (section_key in ('concept', 'shot_list', 'mood_board', 'color_palette', 'wardrobe', 'thank_you', 'from_studio')),
  content jsonb not null default '{}'::jsonb,
  position integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (brief_id, section_key)
);

create table public.portfolio_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete cascade,
  title text not null,
  session_type text not null default 'family',
  tags text[] not null default '{}',
  description text,
  embedding vector,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index portfolio_items_org_type_idx on public.portfolio_items (organization_id, session_type) where is_active;

create table public.concierge_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  role text not null check (role in ('client', 'assistant', 'system')),
  body_text text not null default '',
  partial_text text,
  status text not null default 'complete' check (status in ('queued', 'streaming', 'complete', 'waiting_for_studio')),
  job_id uuid,
  created_at timestamptz not null default now()
);
create index concierge_messages_project_idx on public.concierge_messages (organization_id, project_id, created_at);

create table public.ai_worker_credentials (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  token_hash text not null unique,
  token_prefix text not null,
  label text not null default 'EC AI Server',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  rotated_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz
);
create index ai_worker_credentials_org_idx on public.ai_worker_credentials (organization_id) where revoked_at is null;

create table public.ai_worker_heartbeats (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  credential_id uuid references public.ai_worker_credentials(id) on delete set null,
  status text not null default 'offline' check (status in ('online', 'busy', 'paused', 'offline')),
  queue_depth integer not null default 0,
  running_job_type text,
  capacity jsonb not null default '{}'::jsonb,
  last_seen_at timestamptz not null default now()
);

create table public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  job_type text not null check (job_type in ('concierge_reply', 'analyze_inspo', 'embed', 'generate_brief', 'regenerate_section', 'concept_image')),
  priority integer not null default 50,
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  status text not null default 'pending' check (status in ('pending', 'running', 'retry', 'completed', 'failed', 'cancelled')),
  attempts integer not null default 0,
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  lease_expires_at timestamptz,
  last_error text,
  deduplication_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (organization_id, deduplication_key)
);
create index ai_jobs_claim_idx on public.ai_jobs (organization_id, priority, run_after) where status in ('pending', 'retry');

alter table public.concierge_messages
  add constraint concierge_messages_job_fk foreign key (job_id) references public.ai_jobs(id) on delete set null;

create trigger set_session_prep_states_updated_at before update on public.session_prep_states for each row execute function public.set_updated_at();
create trigger set_photoshoot_briefs_updated_at before update on public.photoshoot_briefs for each row execute function public.set_updated_at();
create trigger set_portfolio_items_updated_at before update on public.portfolio_items for each row execute function public.set_updated_at();
create trigger set_ai_jobs_updated_at before update on public.ai_jobs for each row execute function public.set_updated_at();

create trigger tenant_guard_session_prep_states_project before insert or update of organization_id, project_id on public.session_prep_states for each row execute function public.assert_parent_organization('project_id', 'projects');
create trigger tenant_guard_session_prep_states_contact before insert or update of organization_id, contact_id on public.session_prep_states for each row execute function public.assert_parent_organization('contact_id', 'contacts');
create trigger tenant_guard_session_prep_inspo_project before insert or update of organization_id, project_id on public.session_prep_inspo for each row execute function public.assert_parent_organization('project_id', 'projects');
create trigger tenant_guard_session_prep_inspo_contact before insert or update of organization_id, contact_id on public.session_prep_inspo for each row execute function public.assert_parent_organization('contact_id', 'contacts');
create trigger tenant_guard_session_prep_inspo_file before insert or update of organization_id, file_id on public.session_prep_inspo for each row execute function public.assert_parent_organization('file_id', 'files');
create trigger tenant_guard_photoshoot_briefs_project before insert or update of organization_id, project_id on public.photoshoot_briefs for each row execute function public.assert_parent_organization('project_id', 'projects');
create trigger tenant_guard_photoshoot_briefs_contact before insert or update of organization_id, contact_id on public.photoshoot_briefs for each row execute function public.assert_parent_organization('contact_id', 'contacts');
create trigger tenant_guard_photoshoot_brief_sections_brief before insert or update of organization_id, brief_id on public.photoshoot_brief_sections for each row execute function public.assert_parent_organization('brief_id', 'photoshoot_briefs');
create trigger tenant_guard_portfolio_items_file before insert or update of organization_id, file_id on public.portfolio_items for each row execute function public.assert_parent_organization('file_id', 'files');
create trigger tenant_guard_concierge_messages_project before insert or update of organization_id, project_id on public.concierge_messages for each row execute function public.assert_parent_organization('project_id', 'projects');
create trigger tenant_guard_concierge_messages_contact before insert or update of organization_id, contact_id on public.concierge_messages for each row execute function public.assert_parent_organization('contact_id', 'contacts');
create trigger tenant_guard_ai_jobs_project before insert or update of organization_id, project_id on public.ai_jobs for each row execute function public.assert_parent_organization('project_id', 'projects');

alter table public.session_prep_states enable row level security;
alter table public.session_prep_inspo enable row level security;
alter table public.photoshoot_briefs enable row level security;
alter table public.photoshoot_brief_sections enable row level security;
alter table public.portfolio_items enable row level security;
alter table public.concierge_messages enable row level security;
alter table public.ai_worker_credentials enable row level security;
alter table public.ai_worker_heartbeats enable row level security;
alter table public.ai_jobs enable row level security;

create policy session_prep_states_staff_all on public.session_prep_states for all to authenticated
  using (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]))
  with check (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]));
create policy session_prep_states_portal_select on public.session_prep_states for select to authenticated
  using (public.is_portal_contact(organization_id, contact_id));

create policy session_prep_inspo_staff_all on public.session_prep_inspo for all to authenticated
  using (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]))
  with check (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]));
create policy session_prep_inspo_portal_select on public.session_prep_inspo for select to authenticated
  using (public.is_portal_contact(organization_id, contact_id));

create policy photoshoot_briefs_staff_all on public.photoshoot_briefs for all to authenticated
  using (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]))
  with check (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]));
create policy photoshoot_briefs_portal_select on public.photoshoot_briefs for select to authenticated
  using (status = 'published' and public.is_portal_contact(organization_id, contact_id));

create policy photoshoot_brief_sections_staff_all on public.photoshoot_brief_sections for all to authenticated
  using (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]))
  with check (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]));
create policy photoshoot_brief_sections_portal_select on public.photoshoot_brief_sections for select to authenticated
  using (exists (
    select 1 from public.photoshoot_briefs b
    where b.id = brief_id and b.status = 'published' and public.is_portal_contact(b.organization_id, b.contact_id)
  ));

create policy portfolio_items_staff_all on public.portfolio_items for all to authenticated
  using (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]))
  with check (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]));

create policy concierge_messages_staff_select on public.concierge_messages for select to authenticated
  using (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]));
create policy concierge_messages_portal_select on public.concierge_messages for select to authenticated
  using (public.is_portal_contact(organization_id, contact_id));

create policy ai_worker_credentials_admin_select on public.ai_worker_credentials for select to authenticated
  using (public.has_org_role(organization_id, array['owner','admin']::public.app_role[]));
create policy ai_worker_heartbeats_staff_select on public.ai_worker_heartbeats for select to authenticated
  using (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]));
create policy ai_jobs_staff_select on public.ai_jobs for select to authenticated
  using (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]));

create or replace function public.session_prep_deposit_paid(target_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.invoices i
    where i.project_id = target_project_id
      and i.deleted_at is null
      and i.status = 'paid'
      and (i.kind = 'deposit' or not exists (
        select 1 from public.invoices d
        where d.project_id = target_project_id and d.deleted_at is null and d.kind = 'deposit'
      ))
  );
$$;

create or replace function public.session_prep_has_session_date(target_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects p where p.id = target_project_id and p.deleted_at is null and p.start_at is not null)
      or exists (select 1 from public.appointments a where a.project_id = target_project_id and a.status = 'scheduled');
$$;

create or replace function public.evaluate_session_prep_unlock(target_project_id uuid)
returns public.session_prep_states
language plpgsql security definer set search_path = '' as $$
declare
  project public.projects%rowtype;
  state public.session_prep_states%rowtype;
  should_unlock boolean;
begin
  select * into project from public.projects where id = target_project_id and deleted_at is null;
  if not found then raise exception 'project not found'; end if;

  insert into public.session_prep_states(organization_id, project_id, contact_id, status)
  values (project.organization_id, project.id, project.contact_id, 'locked')
  on conflict (project_id) do nothing;

  select * into state from public.session_prep_states where project_id = project.id for update;

  if state.unlock_override = 'locked' then
    should_unlock := false;
  elsif state.unlock_override = 'unlocked' then
    should_unlock := true;
  else
    should_unlock := public.session_prep_deposit_paid(project.id) and public.session_prep_has_session_date(project.id);
  end if;

  if should_unlock then
    update public.session_prep_states
      set unlocked_at = coalesce(unlocked_at, now()),
          status = case when status = 'locked' then 'unlocked' else status end
      where id = state.id
      returning * into state;
  else
    update public.session_prep_states
      set status = case when status in ('unlocked', 'collecting') then 'locked' else status end
      where id = state.id
      returning * into state;
  end if;
  return state;
end;
$$;

create or replace function public.session_prep_unlock_from_invoice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.project_id is not null then
    perform public.evaluate_session_prep_unlock(new.project_id);
  end if;
  return new;
end;
$$;
create trigger invoices_session_prep_unlock after insert or update of status, project_id, kind, amount_paid on public.invoices
for each row execute function public.session_prep_unlock_from_invoice();

create or replace function public.session_prep_unlock_from_project()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.evaluate_session_prep_unlock(new.id);
  return new;
end;
$$;
create trigger projects_session_prep_unlock after insert or update of start_at on public.projects
for each row execute function public.session_prep_unlock_from_project();

create or replace function public.session_prep_unlock_from_appointment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.project_id is not null then
    perform public.evaluate_session_prep_unlock(new.project_id);
  end if;
  return new;
end;
$$;
create trigger appointments_session_prep_unlock after insert or update of starts_at, status, project_id on public.appointments
for each row execute function public.session_prep_unlock_from_appointment();

create or replace function public.staff_set_session_prep_override(target_project_id uuid, override_value text)
returns public.session_prep_states
language plpgsql security definer set search_path = '' as $$
declare project public.projects%rowtype; state public.session_prep_states%rowtype;
begin
  select * into project from public.projects where id = target_project_id and deleted_at is null;
  if not found or not public.has_org_role(project.organization_id, array['owner','admin','manager','staff']::public.app_role[]) then
    raise exception 'project not found';
  end if;
  if override_value is not null and override_value not in ('unlocked', 'locked') then
    raise exception 'invalid override';
  end if;
  perform public.evaluate_session_prep_unlock(project.id);
  update public.session_prep_states set unlock_override = override_value where project_id = project.id;
  state := public.evaluate_session_prep_unlock(project.id);
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, project_id, entity_type, entity_id, action, summary, metadata)
  values (project.organization_id, auth.uid(), project.contact_id, project.id, 'session_prep', state.id, 'session_prep.override', 'Session prep unlock override updated', jsonb_build_object('override', override_value));
  return state;
end;
$$;
grant execute on function public.staff_set_session_prep_override(uuid, text) to authenticated;

create or replace function public.portal_save_session_prep_notes(target_project_id uuid, pinterest text, notes_value jsonb)
returns public.session_prep_states
language plpgsql security definer set search_path = '' as $$
declare project public.projects%rowtype; state public.session_prep_states%rowtype;
begin
  select * into project from public.projects where id = target_project_id and deleted_at is null;
  if not found or not public.is_portal_contact(project.organization_id, project.contact_id) then
    raise exception 'project not found';
  end if;
  state := public.evaluate_session_prep_unlock(project.id);
  if state.unlocked_at is null or state.status = 'locked' then raise exception 'session prep is locked'; end if;
  update public.session_prep_states
    set pinterest_url = nullif(trim(pinterest), ''),
        notes = coalesce(notes_value, '{}'::jsonb),
        status = case when status in ('unlocked', 'locked') then 'collecting' else status end
    where project_id = project.id
    returning * into state;
  return state;
end;
$$;
grant execute on function public.portal_save_session_prep_notes(uuid, text, jsonb) to authenticated;

create or replace function public.enqueue_ai_job(
  org_id uuid, target_project_id uuid, target_contact_id uuid, job_type_value text, payload_value jsonb, dedupe text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare job_id uuid; job_priority integer;
begin
  job_priority := case job_type_value
    when 'concierge_reply' then 10
    when 'analyze_inspo' then 20
    when 'embed' then 30
    when 'generate_brief' then 40
    when 'regenerate_section' then 40
    when 'concept_image' then 90
    else 50
  end;
  insert into public.ai_jobs(organization_id, project_id, contact_id, job_type, priority, payload, deduplication_key)
  values (org_id, target_project_id, target_contact_id, job_type_value, job_priority, coalesce(payload_value, '{}'::jsonb), dedupe)
  on conflict (organization_id, deduplication_key) do update
    set status = case when public.ai_jobs.status in ('completed', 'failed', 'cancelled') then 'pending' else public.ai_jobs.status end,
        run_after = case when public.ai_jobs.status in ('completed', 'failed', 'cancelled') then now() else public.ai_jobs.run_after end,
        payload = excluded.payload
  returning id into job_id;
  return job_id;
end;
$$;
revoke all on function public.enqueue_ai_job(uuid, uuid, uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.enqueue_ai_job(uuid, uuid, uuid, text, jsonb, text) to service_role;

create or replace function public.claim_ai_jobs(org_id uuid, worker_name text, allowed_types text[], batch_size integer default 1)
returns setof public.ai_jobs
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() <> 'service_role' then raise exception 'service role required'; end if;
  return query
  with claimed as (
    select id from public.ai_jobs
    where organization_id = org_id
      and status in ('pending', 'retry')
      and run_after <= now()
      and (lease_expires_at is null or lease_expires_at < now())
      and (allowed_types is null or job_type = any(allowed_types))
    order by priority asc, run_after asc
    for update skip locked
    limit least(greatest(batch_size, 1), 5)
  )
  update public.ai_jobs j
    set status = 'running',
        locked_at = now(),
        locked_by = worker_name,
        lease_expires_at = now() + interval '10 minutes',
        attempts = attempts + 1
  from claimed
  where j.id = claimed.id
  returning j.*;
end;
$$;
revoke all on function public.claim_ai_jobs(uuid, text, text[], integer) from public, anon, authenticated;
grant execute on function public.claim_ai_jobs(uuid, text, text[], integer) to service_role;

create or replace function public.match_portfolio_items(org_id uuid, query_embedding vector, session_type_filter text, match_count integer default 6)
returns table (id uuid, title text, session_type text, file_id uuid, distance float)
language sql stable security definer set search_path = '' as $$
  select p.id, p.title, p.session_type, p.file_id, (p.embedding <=> query_embedding)::float as distance
  from public.portfolio_items p
  where p.organization_id = org_id
    and p.is_active
    and p.embedding is not null
    and (session_type_filter is null or p.session_type = session_type_filter)
  order by p.embedding <=> query_embedding
  limit least(greatest(match_count, 1), 12);
$$;
revoke all on function public.match_portfolio_items(uuid, vector, text, integer) from public, anon, authenticated;
grant execute on function public.match_portfolio_items(uuid, vector, text, integer) to service_role;

revoke all on function public.evaluate_session_prep_unlock(uuid) from public, anon;
grant execute on function public.evaluate_session_prep_unlock(uuid) to authenticated, service_role;
revoke all on function public.session_prep_deposit_paid(uuid) from public, anon, authenticated;
revoke all on function public.session_prep_has_session_date(uuid) from public, anon, authenticated;
