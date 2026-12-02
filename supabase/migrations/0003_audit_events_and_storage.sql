-- Let a signed-in user append non-certify events (export, file, qbo_post) to the
-- append-only audit_log, scoped to a client they are assigned to. Certification
-- has its own function; this covers the rest of spec section 9's audit trail
-- without granting direct insert on audit_log. Also create the private Storage
-- bucket that generated CPR exports are written to.

create or replace function log_compliance_event(
  p_action text,
  p_entity text,
  p_entity_id uuid,
  p_firm_client_id uuid,
  p_after jsonb
) returns void
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if p_action not in ('export', 'qbo_post', 'file') then
    raise exception 'unsupported audit action %', p_action;
  end if;
  if not app_has_client(p_firm_client_id) then
    raise exception 'not assigned to this client';
  end if;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, after_json)
    values (v_uid, p_action, p_entity, p_entity_id, p_firm_client_id, p_after);
end;
$$;

revoke execute on function log_compliance_event(text, text, uuid, uuid, jsonb) from anon, public;
grant execute on function log_compliance_event(text, text, uuid, uuid, jsonb) to authenticated, service_role;

insert into storage.buckets (id, name, public)
values ('exports', 'exports', false)
on conflict (id) do nothing;
