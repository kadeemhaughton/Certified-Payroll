-- Address Supabase security advisories.
-- 1. Pin search_path on the trigger functions (defense in depth).
-- 2. Stop anon from calling the SECURITY DEFINER functions over PostgREST RPC.
--    The app_* helpers stay callable by signed-in users because the RLS policies
--    evaluate them, and they only ever reveal the caller's own access booleans;
--    certify_payroll stays callable by signed-in users because that is the
--    certification API, and it enforces the onshore_approver role internally.

alter function payrolls_write_guard() set search_path = public;
alter function audit_log_no_mutation() set search_path = public;
alter function freeze_certified_lines() set search_path = public;

revoke execute on function app_user_role() from anon, public;
revoke execute on function app_is_admin() from anon, public;
revoke execute on function app_has_client(uuid) from anon, public;
revoke execute on function certify_payroll(uuid, jsonb) from anon, public;

grant execute on function app_user_role() to authenticated, service_role;
grant execute on function app_is_admin() to authenticated, service_role;
grant execute on function app_has_client(uuid) to authenticated, service_role;
grant execute on function certify_payroll(uuid, jsonb) to authenticated, service_role;
