-- Address the wiring review: close the two database-level gaps the new filing
-- and add-worker paths exposed.
--
-- (1) The status of a certified payroll was only protected against being set TO
-- 'certified'; a direct PostgREST UPDATE could still advance, skip, reverse, or
-- revert the filing status (certified -> filed, filed -> draft, ...) through the
-- payrolls_rw policy, with no approver role check, no one-step transition check,
-- and no audit_log entry. Gate every status change on a certified payroll behind
-- a GUC that only certify_payroll() (certifying) or advance_payroll_filing()
-- (new filing GUC) sets, mirroring how computed_json and review_state are gated.
--
-- (2) A submitted draft's lines were still mutable: createPayrollLine and the
-- hours-persist path only checked status='draft', and a direct UPDATE to
-- payroll_lines could change a submitted payroll before the approver acted. Lock
-- the lines of a submitted payroll at the trigger level, the same place
-- certified lines are frozen.

create or replace function payrolls_write_guard() returns trigger
  language plpgsql set search_path = public as $$
declare
  certifying boolean := coalesce(current_setting('plumbline.certifying', true), '') = 'on';
  workflow boolean := coalesce(current_setting('plumbline.workflow', true), '') = 'on';
  filing boolean := coalesce(current_setting('plumbline.filing', true), '') = 'on';
begin
  if OLD.computed_json is not null then
    if NEW.computed_json is distinct from OLD.computed_json then
      raise exception 'computed_json is immutable once a payroll is certified';
    end if;
    if NEW.project_id is distinct from OLD.project_id
       or NEW.week_ending is distinct from OLD.week_ending
       or NEW.payroll_number is distinct from OLD.payroll_number then
      raise exception 'the header of a certified payroll is immutable';
    end if;
    -- The filing status of a certified payroll may change only through
    -- advance_payroll_filing() (filing GUC); certify_payroll() also carries the
    -- certifying GUC. This closes the ungated PostgREST path.
    if NEW.status is distinct from OLD.status and not filing and not certifying then
      raise exception 'the filing status of a certified payroll may only change through advance_payroll_filing()';
    end if;
  end if;
  if not certifying then
    if NEW.status = 'certified' and OLD.status is distinct from 'certified' then
      raise exception 'certification must go through certify_payroll()';
    end if;
    if OLD.computed_json is null and NEW.computed_json is not null then
      raise exception 'computed_json may only be set by certify_payroll()';
    end if;
  end if;
  if not certifying and not workflow then
    if NEW.review_state is distinct from OLD.review_state
       or NEW.submitted_by is distinct from OLD.submitted_by
       or NEW.submitted_at is distinct from OLD.submitted_at then
      raise exception 'review_state may only change through submit_for_review() or request_changes()';
    end if;
  end if;
  return NEW;
end;
$$;

-- advance_payroll_filing now sets the filing GUC so its own status UPDATE passes
-- the guard above, while direct updates (which do not set it) are rejected.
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
  if not (
    (p_target = 'lcp_review' and v_from = 'certified') or
    (p_target = 'filed' and v_from = 'lcp_review')
  ) then
    raise exception 'invalid filing transition from % to %', v_from, p_target;
  end if;

  perform set_config('plumbline.filing', 'on', true);
  update payrolls set status = p_target where id = p_payroll_id returning * into v_payroll;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, before_json, after_json)
    values (v_uid, 'filing_advance', 'payroll', p_payroll_id, v_fc,
            jsonb_build_object('status', v_from), jsonb_build_object('status', p_target));
  return v_payroll;
end;
$$;

revoke execute on function advance_payroll_filing(uuid, payroll_status) from anon, public;
grant execute on function advance_payroll_filing(uuid, payroll_status) to authenticated, service_role;

-- Lock the lines of a SUBMITTED payroll (not just a certified one) so a preparer
-- cannot change workers or hours after submitting for review. request_changes()
-- returns the payroll to 'changes_requested', which unlocks it again.
create or replace function freeze_certified_lines() returns trigger
  language plpgsql set search_path = public as $$
declare
  parent_computed jsonb;
  parent_review payroll_review_state;
begin
  select computed_json, review_state into parent_computed, parent_review from payrolls
    where id = coalesce(NEW.payroll_id, OLD.payroll_id);
  if parent_computed is not null then
    raise exception 'the lines of a certified payroll are immutable';
  end if;
  if parent_review = 'submitted' then
    raise exception 'the lines of a submitted payroll are locked until the approver acts';
  end if;
  return coalesce(NEW, OLD);
end;
$$;
