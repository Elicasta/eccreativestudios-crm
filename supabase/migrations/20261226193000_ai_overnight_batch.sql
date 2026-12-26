-- Overnight batch lane for local AI jobs. Realtime jobs stay available during the day.

alter table public.ai_jobs
  add column if not exists lane text not null default 'realtime' check (lane in ('realtime', 'batch')),
  add column if not exists run_now boolean not null default false,
  add column if not exists quality text not null default 'fast' check (quality in ('fast', 'high')),
  add column if not exists not_before timestamptz,
  add column if not exists eta_label text;

create index if not exists ai_jobs_lane_idx on public.ai_jobs (organization_id, lane, priority, run_after)
  where status in ('pending', 'retry');

create table if not exists public.ai_morning_summaries (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  summary_date date not null,
  payload jsonb not null default '{}'::jsonb,
  sent_at timestamptz not null default now(),
  primary key (organization_id, summary_date)
);
alter table public.ai_morning_summaries enable row level security;
create policy ai_morning_summaries_staff_select on public.ai_morning_summaries for select to authenticated
  using (public.has_org_role(organization_id, array['owner','admin','manager','staff']::public.app_role[]));

create or replace function public.enqueue_ai_job(
  org_id uuid, target_project_id uuid, target_contact_id uuid, job_type_value text, payload_value jsonb, dedupe text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  job_id uuid;
  job_priority integer;
  job_lane text;
  job_quality text;
  job_eta text;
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
  job_lane := case
    when job_type_value in ('concierge_reply', 'analyze_inspo') then 'realtime'
    else 'batch'
  end;
  job_quality := case when job_lane = 'batch' then 'high' else 'fast' end;
  job_eta := case when job_lane = 'batch' then 'queued for tonight' else 'queued' end;
  insert into public.ai_jobs(
    organization_id, project_id, contact_id, job_type, priority, payload, deduplication_key, lane, quality, eta_label
  )
  values (
    org_id, target_project_id, target_contact_id, job_type_value, job_priority,
    coalesce(payload_value, '{}'::jsonb), dedupe, job_lane, job_quality, job_eta
  )
  on conflict (organization_id, deduplication_key) do update
    set status = case when public.ai_jobs.status in ('completed', 'failed', 'cancelled') then 'pending' else public.ai_jobs.status end,
        run_after = case when public.ai_jobs.status in ('completed', 'failed', 'cancelled') then now() else public.ai_jobs.run_after end,
        payload = excluded.payload,
        lane = excluded.lane,
        quality = excluded.quality,
        eta_label = excluded.eta_label,
        run_now = false
  returning id into job_id;
  return job_id;
end;
$$;

create or replace function public.claim_ai_jobs(
  org_id uuid, worker_name text, allowed_types text[], batch_size integer default 1, claim_lane text default 'realtime'
) returns setof public.ai_jobs
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() <> 'service_role' then raise exception 'service role required'; end if;
  return query
  with claimed as (
    select id from public.ai_jobs
    where organization_id = org_id
      and status in ('pending', 'retry')
      and run_after <= now()
      and (not_before is null or not_before <= now() or run_now)
      and (lease_expires_at is null or lease_expires_at < now())
      and (allowed_types is null or job_type = any(allowed_types))
      and (
        claim_lane = 'all'
        or run_now
        or lane = claim_lane
      )
    order by run_now desc, priority asc, run_after asc
    for update skip locked
    limit least(greatest(batch_size, 1), 5)
  )
  update public.ai_jobs j
    set status = 'running',
        locked_at = now(),
        locked_by = worker_name,
        lease_expires_at = now() + interval '10 minutes',
        attempts = attempts + 1,
        eta_label = 'running'
  from claimed
  where j.id = claimed.id
  returning j.*;
end;
$$;
revoke all on function public.claim_ai_jobs(uuid, text, text[], integer, text) from public, anon, authenticated;
grant execute on function public.claim_ai_jobs(uuid, text, text[], integer, text) to service_role;

-- Keep the previous 4-argument claim signature working for older workers.
create or replace function public.claim_ai_jobs(org_id uuid, worker_name text, allowed_types text[], batch_size integer default 1)
returns setof public.ai_jobs
language sql security definer set search_path = '' as $$
  select * from public.claim_ai_jobs(org_id, worker_name, allowed_types, batch_size, 'all');
$$;
revoke all on function public.claim_ai_jobs(uuid, text, text[], integer) from public, anon, authenticated;
grant execute on function public.claim_ai_jobs(uuid, text, text[], integer) to service_role;

create or replace function public.staff_run_ai_job_now(target_job_id uuid)
returns public.ai_jobs
language plpgsql security definer set search_path = '' as $$
declare job public.ai_jobs%rowtype;
begin
  select * into job from public.ai_jobs where id = target_job_id;
  if not found or not public.has_org_role(job.organization_id, array['owner','admin','manager','staff']::public.app_role[]) then
    raise exception 'job not found';
  end if;
  update public.ai_jobs
    set run_now = true,
        lane = 'realtime',
        quality = 'fast',
        eta_label = 'run now',
        not_before = now(),
        run_after = now()
    where id = job.id
    returning * into job;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, project_id, entity_type, entity_id, action, summary)
  values (job.organization_id, auth.uid(), job.contact_id, job.project_id, 'ai_job', job.id, 'ai_job.run_now', 'Staff asked the local AI server to run a batch job now');
  return job;
end;
$$;
grant execute on function public.staff_run_ai_job_now(uuid) to authenticated;
