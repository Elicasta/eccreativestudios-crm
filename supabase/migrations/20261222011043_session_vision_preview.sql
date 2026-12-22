CREATE OR REPLACE FUNCTION public.submit_public_inquiry(org_slug text, inquiry_form_slug text, submission_key text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  org public.organizations%rowtype;
  inquiry_form public.forms%rowtype;
  default_pipeline public.pipelines%rowtype;
  first_stage public.pipeline_stages%rowtype;
  source_id uuid;
  contact_id uuid;
  submission_id uuid;
  opportunity_id uuid;
  normalized_email text := lower(trim(payload ->> 'email'));
  display_first_name text := trim(coalesce(payload ->> 'firstName', payload ->> 'name', ''));
begin
  if submission_key is null or length(submission_key) < 12 then raise exception 'invalid submission key'; end if;
  if normalized_email is null or normalized_email = '' or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then raise exception 'invalid email'; end if;
  if display_first_name = '' then raise exception 'name is required'; end if;

  select * into org from public.organizations where slug = org_slug and deleted_at is null;
  if not found then raise exception 'organization not found'; end if;
  select * into inquiry_form from public.forms where organization_id = org.id and slug = inquiry_form_slug and status = 'published';
  if not found then raise exception 'form not found'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(org.id::text || ':' || submission_key, 0));
  select id into submission_id from public.form_submissions where organization_id = org.id and idempotency_key = submission_key;
  if submission_id is not null then
    select fs.contact_id into contact_id from public.form_submissions fs where fs.id = submission_id;
    return jsonb_build_object('submissionId', submission_id, 'contactId', contact_id, 'duplicate', true);
  end if;

  select id into contact_id from public.contacts where organization_id = org.id and lower(email) = normalized_email and deleted_at is null limit 1;
  if contact_id is null then
    insert into public.contacts(organization_id, kind, first_name, last_name, email, phone, preferences, next_follow_up_at)
    values (org.id, 'lead', display_first_name, nullif(trim(payload ->> 'lastName'), ''), normalized_email, nullif(trim(payload ->> 'phone'), ''),
      jsonb_build_object('inquiry', payload - array['email','firstName','lastName','name','phone']), now() + interval '1 day')
    on conflict do nothing returning id into contact_id;
    if contact_id is null then select id into contact_id from public.contacts where organization_id = org.id and lower(email) = normalized_email and deleted_at is null limit 1; end if;
  else
    update public.contacts set phone = coalesce(nullif(trim(payload ->> 'phone'), ''), phone), next_follow_up_at = least(coalesce(next_follow_up_at, now() + interval '1 day'), now() + interval '1 day') where id = contact_id;
  end if;

  select id into source_id from public.lead_sources where organization_id = org.id and slug = coalesce(nullif(payload ->> 'source', ''), 'website') limit 1;
  if source_id is not null then update public.contacts set lead_source_id = coalesce(lead_source_id, source_id) where id = contact_id; end if;

  insert into public.form_submissions(organization_id, form_id, contact_id, status, values, idempotency_key, submitted_at)
  values (org.id, inquiry_form.id, contact_id, 'submitted', payload, submission_key, now()) returning id into submission_id;

  select * into default_pipeline from public.pipelines where organization_id = org.id and is_default limit 1;
  select * into first_stage from public.pipeline_stages where pipeline_id = default_pipeline.id order by position limit 1;
  if default_pipeline.id is not null and first_stage.id is not null then
    insert into public.opportunities(organization_id, contact_id, pipeline_id, stage_id, title, service_interest, value, probability, source_payload)
    values (org.id, contact_id, default_pipeline.id, first_stage.id,
      concat(display_first_name, ' · ', coalesce(nullif(payload ->> 'service', ''), 'New inquiry')),
      nullif(payload ->> 'service', ''), coalesce(nullif(payload ->> 'estimatedValue', '')::numeric, 0), first_stage.probability,
      jsonb_build_object('formSubmissionId', submission_id)) returning id into opportunity_id;
  end if;

  insert into public.activity_logs(organization_id, contact_id, entity_type, entity_id, action, summary, metadata)
  values (org.id, contact_id, 'form_submission', submission_id, 'inquiry.received', 'New inquiry received', jsonb_build_object('form', inquiry_form.slug));
  insert into public.notifications(organization_id, user_id, type, title, body, action_url)
  select org.id, m.user_id, 'new_inquiry', 'New inquiry', concat(display_first_name, ' submitted ', inquiry_form.name), concat('/contacts/', contact_id)
  from public.organization_members m where m.organization_id = org.id and m.status = 'active' and m.role in ('owner','admin','manager');
  insert into public.automation_runs(organization_id, automation_id, entity_type, entity_id, deduplication_key)
  select org.id, a.id, 'contact', contact_id, concat('inquiry:', submission_id, ':automation:', a.id)
  from public.automations a where a.organization_id = org.id and a.enabled and not a.test_mode and a.trigger_type = 'inquiry.received'
  on conflict (organization_id, deduplication_key) do nothing;

  return jsonb_build_object('submissionId', submission_id, 'contactId', contact_id, 'opportunityId', opportunity_id, 'duplicate', false);
end;
$function$
;
revoke execute on function public.submit_public_inquiry(text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.submit_public_inquiry(text,text,text,jsonb) to service_role;
insert into public.forms(organization_id,name,slug,type,status,confirmation_message,settings) select id,'Session Vision (Preview)','session-vision-preview','inquiry','published','Thank you for sharing your vision.', '{"preview":true}'::jsonb from public.organizations where slug='ec-creative-studios' on conflict(organization_id,slug) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('session-vision-preview','session-vision-preview',false,3145728,array['image/jpeg','image/png','image/webp']) on conflict(id) do nothing;