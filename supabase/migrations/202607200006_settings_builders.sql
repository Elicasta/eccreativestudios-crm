-- Team visibility and transactional builders for launch-critical settings.

alter table public.organization_members add column if not exists invited_email text;

create or replace function public.shares_active_organization(target_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.organization_members mine
    join public.organization_members theirs on theirs.organization_id = mine.organization_id and theirs.status = 'active'
    where mine.user_id = auth.uid() and mine.status = 'active' and theirs.user_id = target_user_id
  );
$$;
grant execute on function public.shares_active_organization(uuid) to authenticated;
create policy profiles_team_select on public.profiles for select to authenticated using (public.shares_active_organization(id));

create or replace function public.staff_create_questionnaire(
  org_id uuid, form_name text, form_slug text, question_labels text[]
) returns uuid language plpgsql security definer set search_path = '' as $$
declare created_form_id uuid; label text; index_value integer := 0;
begin
  if not public.has_org_role(org_id, array['owner','admin','manager']::public.app_role[]) then raise exception 'permission denied'; end if;
  if trim(form_name) = '' or form_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then raise exception 'invalid form'; end if;
  insert into public.forms(organization_id, name, slug, type, status, confirmation_message)
  values (org_id, trim(form_name), form_slug, 'questionnaire', 'published', 'Thank you. Your responses have been saved.') returning id into created_form_id;
  foreach label in array question_labels loop
    if trim(label) <> '' then
      insert into public.form_fields(organization_id, form_id, key, label, type, required, position)
      values (org_id, created_form_id, concat('question_', index_value + 1), trim(label), 'textarea', true, index_value);
      index_value := index_value + 1;
    end if;
  end loop;
  if index_value = 0 then raise exception 'at least one question is required'; end if;
  return created_form_id;
end;
$$;
grant execute on function public.staff_create_questionnaire(uuid, text, text, text[]) to authenticated;

create or replace function public.staff_create_automation(
  org_id uuid, automation_name text, trigger_name text, template_id uuid, task_title text, delay_minutes integer default 0
) returns uuid language plpgsql security definer set search_path = '' as $$
declare automation_id uuid; position_value integer := 0;
begin
  if not public.has_org_role(org_id, array['owner','admin','manager']::public.app_role[]) then raise exception 'permission denied'; end if;
  if trigger_name not in ('inquiry.received','proposal.accepted','contract.signed','payment.received') then raise exception 'unsupported trigger'; end if;
  if template_id is null and nullif(trim(task_title), '') is null then raise exception 'at least one action is required'; end if;
  if template_id is not null and not exists(select 1 from public.email_templates where id = template_id and organization_id = org_id) then raise exception 'email template not found'; end if;
  insert into public.automations(organization_id, name, trigger_type, enabled, test_mode)
  values (org_id, trim(automation_name), trigger_name, false, true) returning id into automation_id;
  if template_id is not null then
    insert into public.automation_steps(organization_id, automation_id, position, action_type, delay_seconds, config)
    values (org_id, automation_id, position_value, 'send_email', greatest(0, delay_minutes) * 60, jsonb_build_object('templateId', template_id));
    position_value := position_value + 1;
  end if;
  if nullif(trim(task_title), '') is not null then
    insert into public.automation_steps(organization_id, automation_id, position, action_type, delay_seconds, config)
    values (org_id, automation_id, position_value, 'create_task', greatest(0, delay_minutes) * 60, jsonb_build_object('title', trim(task_title)));
  end if;
  return automation_id;
end;
$$;
grant execute on function public.staff_create_automation(uuid, text, text, uuid, text, integer) to authenticated;
