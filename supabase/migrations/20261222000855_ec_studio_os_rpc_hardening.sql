-- EC Studio OS staging: deny implicit unauthenticated access to privileged RPCs.
-- Public intake runs through the server-side rate-limited API, not the Data API.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef
  loop
    execute format('revoke execute on function %s from public, anon', f.signature);
  end loop;
end $$;
revoke execute on function public.submit_public_inquiry(text,text,text,jsonb) from authenticated;
revoke execute on function public.handle_new_user() from authenticated;
grant execute on function public.submit_public_inquiry(text,text,text,jsonb) to service_role;
alter function public.set_updated_at() set search_path = '';
