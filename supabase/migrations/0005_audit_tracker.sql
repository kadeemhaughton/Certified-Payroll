-- Phase 2: audit-request tracker (non-AI parts of spec feature 6.5). State
-- changes flow only through SECURITY DEFINER functions that re-check
-- app_has_client and write an append-only audit_log row atomically; a write
-- guard blocks direct PostgREST writes so no state change can skip the audit
-- trail. due_on is computed authoritatively in SQL as received_on + 10 calendar
-- days (the stricter, earlier deadline; see lib/compliance/audit-clock.ts and the
-- README note on the Labor Code 1776 day-count, pending counsel confirmation).

create or replace function create_audit_request(
  p_firm_client_id uuid, p_project_id uuid, p_from_party text, p_request_text text, p_received_on date
) returns audit_requests
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row audit_requests;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not app_has_client(p_firm_client_id) then raise exception 'not assigned to this client'; end if;
  if p_received_on is null then raise exception 'received_on is required'; end if;
  perform set_config('plumbline.audit_writing', 'on', true);
  insert into audit_requests (firm_client_id, project_id, from_party, request_text, received_on, due_on, status)
    values (p_firm_client_id, p_project_id, p_from_party, p_request_text, p_received_on, p_received_on + 10, 'open')
    returning * into v_row;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, after_json)
    values (v_uid, 'audit_open', 'audit_request', v_row.id, p_firm_client_id,
            jsonb_build_object('from_party', p_from_party, 'received_on', p_received_on, 'due_on', v_row.due_on));
  return v_row;
end;
$$;

create or replace function close_audit_request(p_id uuid) returns audit_requests
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_row audit_requests;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select role into v_role from user_profiles where id = v_uid;
  if v_role is null or v_role not in ('onshore_approver', 'admin') then
    raise exception 'only an onshore_approver may close an audit request';
  end if;
  select * into v_row from audit_requests where id = p_id;
  if v_row.id is null then raise exception 'audit request not found'; end if;
  if not app_has_client(v_row.firm_client_id) then raise exception 'not assigned to this client'; end if;
  if v_row.status <> 'open' then raise exception 'audit request is not open'; end if;
  perform set_config('plumbline.audit_writing', 'on', true);
  update audit_requests set status = 'closed' where id = p_id returning * into v_row;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, after_json)
    values (v_uid, 'audit_close', 'audit_request', p_id, v_row.firm_client_id, jsonb_build_object('status', 'closed'));
  return v_row;
end;
$$;

create or replace function attach_audit_response(p_id uuid, p_response_path text, p_ai_run_id uuid) returns audit_requests
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row audit_requests;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_row from audit_requests where id = p_id;
  if v_row.id is null then raise exception 'audit request not found'; end if;
  if not app_has_client(v_row.firm_client_id) then raise exception 'not assigned to this client'; end if;
  if v_row.status <> 'open' then raise exception 'audit request is not open'; end if;
  perform set_config('plumbline.audit_writing', 'on', true);
  update audit_requests set response_path = p_response_path where id = p_id returning * into v_row;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, after_json)
    values (v_uid, 'audit_attach', 'audit_request', p_id, v_row.firm_client_id,
            jsonb_build_object('response_path', p_response_path, 'source', case when p_ai_run_id is null then 'manual' else 'ai' end, 'ai_run_id', p_ai_run_id));
  return v_row;
end;
$$;

-- No audit_requests state change may bypass the functions (and therefore the
-- audit_log append); deletion is forbidden (records are permanent, close them).
create or replace function audit_requests_write_guard() returns trigger
  language plpgsql set search_path = public as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'audit requests cannot be deleted; close them instead';
  end if;
  if coalesce(current_setting('plumbline.audit_writing', true), '') <> 'on' then
    raise exception 'audit requests may only change through their compliance functions';
  end if;
  return NEW;
end;
$$;
create trigger audit_requests_guard before insert or update or delete on audit_requests
  for each row execute function audit_requests_write_guard();

insert into storage.buckets (id, name, public) values ('audit-responses', 'audit-responses', false)
  on conflict (id) do nothing;

revoke execute on function create_audit_request(uuid, uuid, text, text, date) from anon, public;
revoke execute on function close_audit_request(uuid) from anon, public;
revoke execute on function attach_audit_response(uuid, text, uuid) from anon, public;
grant execute on function create_audit_request(uuid, uuid, text, text, date) to authenticated, service_role;
grant execute on function close_audit_request(uuid) to authenticated, service_role;
grant execute on function attach_audit_response(uuid, text, uuid) to authenticated, service_role;
