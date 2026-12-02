-- Advance a certified payroll through the external filing milestones:
-- certified -> lcp_review (approved in LCPtracker) -> filed (accepted at DIR
-- eCPR). Onshore approver / admin only, atomic with an audit_log entry, mirroring
-- the other workflow functions (role + client checks, pinned search_path). Only
-- the status changes; computed_json and the header stay frozen, so the certified
-- snapshot and every export built from it are untouched. No new enum value is
-- needed: draft|certified|lcp_review|filed already exist in payroll_status, and
-- these were previously unreachable because nothing advanced past 'certified'.
create or replace function advance_payroll_filing(p_payroll_id uuid, p_target payroll_status)
  returns payrolls
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_fc uuid;
  v_payroll payrolls;
  v_from payroll_status;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select role into v_role from user_profiles where id = v_uid;
  if v_role is null or v_role not in ('onshore_approver', 'admin') then
    raise exception 'only an onshore_approver may advance filing status';
  end if;
  if p_target not in ('lcp_review', 'filed') then
    raise exception 'filing target must be lcp_review or filed';
  end if;
  select p.firm_client_id into v_fc from payrolls pr join projects p on p.id = pr.project_id where pr.id = p_payroll_id;
  if v_fc is null then raise exception 'payroll not found'; end if;
  if not app_has_client(v_fc) then raise exception 'not assigned to this client'; end if;

  select * into v_payroll from payrolls where id = p_payroll_id for update;
  v_from := v_payroll.status;
  -- Only forward, one step at a time: certified -> lcp_review -> filed.
  if not (
    (p_target = 'lcp_review' and v_from = 'certified') or
    (p_target = 'filed' and v_from = 'lcp_review')
  ) then
    raise exception 'invalid filing transition from % to %', v_from, p_target;
  end if;

  update payrolls set status = p_target where id = p_payroll_id returning * into v_payroll;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, before_json, after_json)
    values (v_uid, 'filing_advance', 'payroll', p_payroll_id, v_fc,
            jsonb_build_object('status', v_from), jsonb_build_object('status', p_target));
  return v_payroll;
end;
$$;

revoke execute on function advance_payroll_filing(uuid, payroll_status) from anon, public;
grant execute on function advance_payroll_filing(uuid, payroll_status) to authenticated, service_role;
