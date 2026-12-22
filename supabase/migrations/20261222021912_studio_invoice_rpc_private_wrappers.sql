alter function public.studio_start_invoice_workflow(uuid,uuid) set schema studio_document_private;
alter function public.studio_invoice_command(uuid,uuid,text,jsonb) set schema studio_document_private;
create function public.studio_start_invoice_workflow(target_invoice_id uuid,request_id uuid) returns public.studio_invoice_workflows language sql security invoker set search_path='' as $$ select studio_document_private.studio_start_invoice_workflow(target_invoice_id,request_id); $$;
create function public.studio_invoice_command(target_invoice_id uuid,request_id uuid,action_name text,input jsonb default '{}'::jsonb) returns public.studio_invoice_workflows language sql security invoker set search_path='' as $$ select studio_document_private.studio_invoice_command(target_invoice_id,request_id,action_name,input); $$;
revoke all on function public.studio_start_invoice_workflow(uuid,uuid),public.studio_invoice_command(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.studio_start_invoice_workflow(uuid,uuid),public.studio_invoice_command(uuid,uuid,text,jsonb) to authenticated;
