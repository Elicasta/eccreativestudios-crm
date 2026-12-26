-- Brief review queue, assignment, comments, and Brief Reviewer RLS.
-- Brief Reviewers can work session prep and briefs. They do not receive invoice, payment, or settings access.

alter table public.photoshoot_briefs
  add column if not exists review_status text not null default 'draft'
    check (review_status in ('draft', 'in_review', 'changes_requested', 'approved', 'published')),
  add column if not exists assignee_id uuid references auth.users(id) on delete set null,
  add column if not exists approved_by uuid references auth.users(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists change_request text;

create table if not exists public.brief_review_comments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brief_id uuid not null references public.photoshoot_briefs(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists brief_review_comments_brief_idx on public.brief_review_comments (brief_id, created_at);

create trigger tenant_guard_brief_review_comments_brief
  before insert or update of organization_id, brief_id on public.brief_review_comments
  for each row execute function public.assert_parent_organization('brief_id', 'photoshoot_briefs');

alter table public.brief_review_comments enable row level security;

create or replace function public.is_brief_reviewer(org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_org_role(org_id, array['owner','admin','manager','staff','brief_reviewer']::public.app_role[]);
$$;
grant execute on function public.is_brief_reviewer(uuid) to authenticated;

create or replace function public.brief_reviewer_assigned(org_id uuid, target_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_org_role(org_id, array['owner','admin','manager','staff']::public.app_role[])
    or exists (
      select 1 from public.photoshoot_briefs b
      where b.organization_id = org_id
        and b.project_id = target_project_id
        and (
          b.assignee_id = auth.uid()
          or b.assignee_id is null
        )
        and public.has_org_role(org_id, array['brief_reviewer']::public.app_role[])
    );
$$;
grant execute on function public.brief_reviewer_assigned(uuid, uuid) to authenticated;

-- Session prep visibility for reviewers. Existing staff policies remain.
create policy session_prep_states_reviewer_select on public.session_prep_states for select to authenticated
  using (public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]) and public.brief_reviewer_assigned(organization_id, project_id));
create policy session_prep_inspo_reviewer_select on public.session_prep_inspo for select to authenticated
  using (public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]) and public.brief_reviewer_assigned(organization_id, project_id));
create policy photoshoot_briefs_reviewer_select on public.photoshoot_briefs for select to authenticated
  using (public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]) and (assignee_id = auth.uid() or assignee_id is null));
create policy photoshoot_briefs_reviewer_update on public.photoshoot_briefs for update to authenticated
  using (public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]) and (assignee_id = auth.uid() or assignee_id is null))
  with check (public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]));
create policy photoshoot_brief_sections_reviewer_all on public.photoshoot_brief_sections for all to authenticated
  using (
    public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[])
    and exists (
      select 1 from public.photoshoot_briefs b
      where b.id = brief_id and (b.assignee_id = auth.uid() or b.assignee_id is null)
    )
  )
  with check (
    public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[])
    and exists (
      select 1 from public.photoshoot_briefs b
      where b.id = brief_id and (b.assignee_id = auth.uid() or b.assignee_id is null)
    )
  );
create policy concierge_messages_reviewer_select on public.concierge_messages for select to authenticated
  using (public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]) and public.brief_reviewer_assigned(organization_id, project_id));
create policy brief_review_comments_staff_all on public.brief_review_comments for all to authenticated
  using (public.is_brief_reviewer(organization_id))
  with check (public.is_brief_reviewer(organization_id));

create policy projects_reviewer_select on public.projects for select to authenticated
  using (deleted_at is null and public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]));
create policy contacts_reviewer_select on public.contacts for select to authenticated
  using (deleted_at is null and public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]));
create policy files_reviewer_select on public.files for select to authenticated
  using (deleted_at is null and public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]));
create policy organizations_reviewer_select on public.organizations for select to authenticated
  using (public.has_org_role(id, array['brief_reviewer']::public.app_role[]));
create policy organization_members_reviewer_select on public.organization_members for select to authenticated
  using (public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]));
create policy ai_jobs_reviewer_select on public.ai_jobs for select to authenticated
  using (public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]));
create policy activity_logs_reviewer_insert on public.activity_logs for insert to authenticated
  with check (public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]));
create policy activity_logs_reviewer_select on public.activity_logs for select to authenticated
  using (public.has_org_role(organization_id, array['brief_reviewer']::public.app_role[]));

create or replace function public.staff_assign_brief_reviewer(target_brief_id uuid, reviewer_id uuid)
returns public.photoshoot_briefs
language plpgsql security definer set search_path = '' as $$
declare brief public.photoshoot_briefs%rowtype;
begin
  select * into brief from public.photoshoot_briefs where id = target_brief_id;
  if not found or not public.is_brief_reviewer(brief.organization_id) then raise exception 'brief not found'; end if;
  if reviewer_id is not null and not exists (
    select 1 from public.organization_members
    where organization_id = brief.organization_id and user_id = reviewer_id and status = 'active'
      and role in ('owner','admin','manager','staff','brief_reviewer')
  ) then raise exception 'reviewer is not an active studio member'; end if;
  update public.photoshoot_briefs set assignee_id = reviewer_id, review_status = case when review_status = 'draft' then 'in_review' else review_status end
    where id = brief.id returning * into brief;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, project_id, entity_type, entity_id, action, summary, metadata)
  values (brief.organization_id, auth.uid(), brief.contact_id, brief.project_id, 'photoshoot_brief', brief.id, 'brief.assigned', 'Brief reviewer assigned', jsonb_build_object('assigneeId', reviewer_id));
  return brief;
end;
$$;
grant execute on function public.staff_assign_brief_reviewer(uuid, uuid) to authenticated;

create or replace function public.staff_review_brief(target_brief_id uuid, decision text, note text default null)
returns public.photoshoot_briefs
language plpgsql security definer set search_path = '' as $$
declare brief public.photoshoot_briefs%rowtype; two_step boolean; actor_role public.app_role;
begin
  select * into brief from public.photoshoot_briefs where id = target_brief_id;
  if not found or not public.is_brief_reviewer(brief.organization_id) then raise exception 'brief not found'; end if;
  select role into actor_role from public.organization_members where organization_id = brief.organization_id and user_id = auth.uid() and status = 'active';
  select coalesce((settings -> 'sessionPrep' ->> 'twoStepApproval')::boolean, false) into two_step
    from public.organizations where id = brief.organization_id;
  if decision = 'changes_requested' then
    update public.photoshoot_briefs
      set review_status = 'changes_requested', status = 'in_review', change_request = nullif(trim(note), '')
      where id = brief.id returning * into brief;
  elsif decision = 'approve' then
    update public.photoshoot_briefs
      set review_status = 'approved', approved_by = auth.uid(), approved_at = now(), change_request = null
      where id = brief.id returning * into brief;
  elsif decision = 'publish' then
    if two_step and actor_role = 'brief_reviewer' then raise exception 'owner publish required'; end if;
    if two_step and brief.review_status <> 'approved' and actor_role not in ('owner','admin') then
      raise exception 'brief must be approved first';
    end if;
    update public.photoshoot_briefs
      set review_status = 'published', status = 'published', published_at = now(), published_by = auth.uid()
      where id = brief.id returning * into brief;
    update public.session_prep_states set status = 'published' where project_id = brief.project_id;
  else
    raise exception 'invalid review decision';
  end if;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, project_id, entity_type, entity_id, action, summary, metadata)
  values (brief.organization_id, auth.uid(), brief.contact_id, brief.project_id, 'photoshoot_brief', brief.id, concat('brief.', decision), concat('Brief ', decision), jsonb_build_object('note', note));
  return brief;
end;
$$;
grant execute on function public.staff_review_brief(uuid, text, text) to authenticated;

-- Reviewers may run a queued brief job now, without gaining finance access.
create or replace function public.staff_run_ai_job_now(target_job_id uuid)
returns public.ai_jobs
language plpgsql security definer set search_path = '' as $$
declare job public.ai_jobs%rowtype;
begin
  select * into job from public.ai_jobs where id = target_job_id;
  if not found or not public.is_brief_reviewer(job.organization_id) then
    raise exception 'job not found';
  end if;
  update public.ai_jobs
    set run_now = true, lane = 'realtime', quality = 'fast', eta_label = 'run now', not_before = now(), run_after = now()
    where id = job.id
    returning * into job;
  insert into public.activity_logs(organization_id, actor_user_id, contact_id, project_id, entity_type, entity_id, action, summary)
  values (job.organization_id, auth.uid(), job.contact_id, job.project_id, 'ai_job', job.id, 'ai_job.run_now', 'Staff asked the local AI server to run a batch job now');
  return job;
end;
$$;
