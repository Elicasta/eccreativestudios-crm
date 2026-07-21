-- Prevent a tenant-scoped child row from referencing a parent in another organization.

create or replace function public.assert_parent_organization()
returns trigger language plpgsql set search_path = '' as $$
declare parent_id uuid; parent_matches boolean; column_name text := tg_argv[0]; parent_table text := tg_argv[1];
begin
  parent_id := nullif(to_jsonb(new) ->> column_name, '')::uuid;
  if parent_id is null then return new; end if;
  execute format('select exists(select 1 from public.%I where id = $1 and organization_id = $2)', parent_table)
    into parent_matches using parent_id, new.organization_id;
  if not parent_matches then raise exception 'cross-organization reference rejected: %.%', tg_table_name, column_name using errcode = '23514'; end if;
  return new;
end;
$$;

do $$
declare spec text[]; trigger_name text;
begin
  foreach spec slice 1 in array array[
    ['contact_tags','contact_id','contacts'], ['contact_tags','tag_id','tags'],
    ['pipeline_stages','pipeline_id','pipelines'],
    ['opportunities','contact_id','contacts'], ['opportunities','pipeline_id','pipelines'], ['opportunities','stage_id','pipeline_stages'],
    ['packages','service_id','services'],
    ['projects','contact_id','contacts'], ['projects','opportunity_id','opportunities'], ['projects','service_id','services'],
    ['project_members','project_id','projects'],
    ['proposals','contact_id','contacts'], ['proposals','opportunity_id','opportunities'],
    ['proposal_items','proposal_id','proposals'], ['proposal_items','package_id','packages'],
    ['contracts','contact_id','contacts'], ['contracts','project_id','projects'], ['contracts','proposal_id','proposals'],
    ['signatures','contract_id','contracts'],
    ['invoices','contact_id','contacts'], ['invoices','project_id','projects'], ['invoices','proposal_id','proposals'], ['invoices','contract_id','contracts'],
    ['invoice_items','invoice_id','invoices'],
    ['payments','invoice_id','invoices'], ['payments','contact_id','contacts'], ['refunds','payment_id','payments'],
    ['appointments','contact_id','contacts'], ['appointments','project_id','projects'],
    ['task_templates','service_id','services'], ['tasks','project_id','projects'], ['tasks','contact_id','contacts'], ['tasks','parent_task_id','tasks'],
    ['task_dependencies','task_id','tasks'], ['task_dependencies','depends_on_task_id','tasks'],
    ['forms','service_id','services'], ['form_fields','form_id','forms'],
    ['form_submissions','form_id','forms'], ['form_submissions','contact_id','contacts'], ['form_submissions','project_id','projects'],
    ['messages','contact_id','contacts'], ['messages','project_id','projects'], ['messages','reply_to_message_id','messages'],
    ['email_events','message_id','messages'],
    ['automation_steps','automation_id','automations'], ['automation_runs','automation_id','automations'],
    ['files','contact_id','contacts'], ['files','project_id','projects'],
    ['activity_logs','contact_id','contacts'], ['activity_logs','project_id','projects'],
    ['custom_field_values','custom_field_id','custom_fields'],
    ['client_portal_memberships','contact_id','contacts']
  ]::text[][] loop
    trigger_name := format('tenant_guard_%s_%s', spec[1], spec[2]);
    execute format('create trigger %I before insert or update of organization_id, %I on public.%I for each row execute function public.assert_parent_organization(%L, %L)',
      trigger_name, spec[2], spec[1], spec[2], spec[3]);
  end loop;
end $$;

-- Team assignments must also belong to the organization.
create or replace function public.assert_assigned_member()
returns trigger language plpgsql set search_path = '' as $$
declare assigned_id uuid; member_matches boolean; column_name text := tg_argv[0];
begin
  assigned_id := nullif(to_jsonb(new) ->> column_name, '')::uuid;
  if assigned_id is null then return new; end if;
  select exists(select 1 from public.organization_members where organization_id = new.organization_id and user_id = assigned_id and status = 'active') into member_matches;
  if not member_matches then raise exception 'assigned user is not an active organization member' using errcode = '23514'; end if;
  return new;
end;
$$;

create trigger project_member_guard before insert or update of organization_id, user_id on public.project_members for each row execute function public.assert_assigned_member('user_id');
create trigger appointment_assignee_guard before insert or update of organization_id, assigned_user_id on public.appointments for each row execute function public.assert_assigned_member('assigned_user_id');
create trigger task_assignee_guard before insert or update of organization_id, assignee_id on public.tasks for each row execute function public.assert_assigned_member('assignee_id');
