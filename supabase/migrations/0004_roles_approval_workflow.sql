-- Phase 2: explicit preparer -> approver handoff, admin invariants, and a
-- certification submit-gate. The handoff is an orthogonal review_state column
-- within status='draft'; no value is added to the payroll_status enum, so
-- draft|certified|lcp_review|filed keep their 1:1 mapping to external milestones.
-- All transitions go through SECURITY DEFINER functions that mirror
-- certify_payroll (role + client checks, atomic audit_log write, pinned
-- search_path). Certified-payroll immutability and append-only audit_log are
-- preserved; the only read-side widening is an admin carve-out so global
-- (null firm_client_id) audit events are visible to admins.

create type payroll_review_state as enum ('preparing', 'submitted', 'changes_requested');

alter table payrolls
  add column review_state payroll_review_state not null default 'preparing',
  add column submitted_by uuid references auth.users (id),
  add column submitted_at timestamptz,
  add column review_note text;

create index idx_payrolls_review on payrolls (review_state) where status = 'draft';

-- Extend the write guard: review_state / submitted_by / submitted_at may change
-- only inside the workflow functions (which set the plumbline.workflow GUC) or
-- during certification (plumbline.certifying GUC). This closes the direct
-- PostgREST bypass, exactly as computed_json and certification already are.
create or replace function payrolls_write_guard() returns trigger
  language plpgsql set search_path = public as $$
declare
  certifying boolean := coalesce(current_setting('plumbline.certifying', true), '') = 'on';
  workflow boolean := coalesce(current_setting('plumbline.workflow', true), '') = 'on';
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

create or replace function submit_for_review(p_payroll_id uuid) returns payrolls
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_fc uuid;
  v_payroll payrolls;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select role into v_role from user_profiles where id = v_uid;
  if v_role is null or v_role not in ('offshore_preparer', 'admin') then
    raise exception 'only a preparer may submit a payroll for review';
  end if;
  select p.firm_client_id into v_fc from payrolls pr join projects p on p.id = pr.project_id where pr.id = p_payroll_id;
  if v_fc is null then raise exception 'payroll not found'; end if;
  if not app_has_client(v_fc) then raise exception 'not assigned to this client'; end if;
  select * into v_payroll from payrolls where id = p_payroll_id;
  if v_payroll.status <> 'draft' then raise exception 'only a draft payroll can be submitted'; end if;
  if v_payroll.review_state not in ('preparing', 'changes_requested') then
    raise exception 'payroll is already submitted for review';
  end if;
  perform set_config('plumbline.workflow', 'on', true);
  update payrolls set review_state = 'submitted', submitted_by = v_uid, submitted_at = now(), review_note = null
    where id = p_payroll_id returning * into v_payroll;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, after_json)
    values (v_uid, 'submit', 'payroll', p_payroll_id, v_fc, jsonb_build_object('review_state', 'submitted'));
  return v_payroll;
end;
$$;

create or replace function request_changes(p_payroll_id uuid, p_note text) returns payrolls
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_fc uuid;
  v_payroll payrolls;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select role into v_role from user_profiles where id = v_uid;
  if v_role is null or v_role not in ('onshore_approver', 'admin') then
    raise exception 'only an onshore_approver may request changes';
  end if;
  select p.firm_client_id into v_fc from payrolls pr join projects p on p.id = pr.project_id where pr.id = p_payroll_id;
  if v_fc is null then raise exception 'payroll not found'; end if;
  if not app_has_client(v_fc) then raise exception 'not assigned to this client'; end if;
  select * into v_payroll from payrolls where id = p_payroll_id;
  if v_payroll.status <> 'draft' or v_payroll.review_state <> 'submitted' then
    raise exception 'only a submitted draft can be sent back';
  end if;
  perform set_config('plumbline.workflow', 'on', true);
  update payrolls set review_state = 'changes_requested', review_note = p_note
    where id = p_payroll_id returning * into v_payroll;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, after_json)
    values (v_uid, 'request_changes', 'payroll', p_payroll_id, v_fc, jsonb_build_object('review_state', 'changes_requested'));
  return v_payroll;
end;
$$;

-- Certification now requires the payroll to have been submitted for review.
create or replace function certify_payroll(p_payroll_id uuid, p_computed jsonb) returns payrolls
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_fc uuid;
  v_payroll payrolls;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select role into v_role from user_profiles where id = v_uid;
  if v_role is null or v_role not in ('onshore_approver', 'admin') then
    raise exception 'only an onshore_approver may certify a payroll';
  end if;
  select p.firm_client_id into v_fc from payrolls pr join projects p on p.id = pr.project_id where pr.id = p_payroll_id;
  if v_fc is null then raise exception 'payroll not found'; end if;
  if not app_has_client(v_fc) then raise exception 'not assigned to this client'; end if;
  select * into v_payroll from payrolls where id = p_payroll_id;
  if v_payroll.status <> 'draft' then raise exception 'payroll is not in draft status (currently %)', v_payroll.status; end if;
  if v_payroll.review_state <> 'submitted' then
    raise exception 'payroll must be submitted for review before certification';
  end if;
  perform set_config('plumbline.certifying', 'on', true);
  update payrolls set status = 'certified', computed_json = p_computed, certified_by = v_uid, certified_at = now()
    where id = p_payroll_id returning * into v_payroll;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, before_json, after_json)
    values (v_uid, 'certify', 'payroll', p_payroll_id, v_fc,
            jsonb_build_object('status', 'draft', 'review_state', 'submitted'),
            jsonb_build_object('status', 'certified', 'grossCents', p_computed #> '{totals,grossCents}'));
  return v_payroll;
end;
$$;

-- Admin audit events (null firm_client_id for user/role changes).
create or replace function log_admin_event(
  p_action text, p_entity text, p_entity_id uuid, p_firm_client_id uuid, p_after jsonb
) returns void
  language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not app_is_admin() then raise exception 'admin only'; end if;
  if p_action not in ('user_create', 'role_change', 'client_assign', 'client_unassign', 'user_disable') then
    raise exception 'unsupported admin action %', p_action;
  end if;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, after_json)
    values (v_uid, p_action, p_entity, p_entity_id, p_firm_client_id, p_after);
end;
$$;

-- There must always be at least one admin; enforced against every write path
-- (routes, service role, and the seed script), since triggers ignore RLS bypass.
create or replace function protect_admin_invariants() returns trigger
  language plpgsql set search_path = public as $$
begin
  if (TG_OP = 'DELETE' and OLD.role = 'admin')
     or (TG_OP = 'UPDATE' and OLD.role = 'admin' and NEW.role is distinct from 'admin') then
    if (select count(*) from user_profiles where role = 'admin') <= 1 then
      raise exception 'cannot remove the last admin';
    end if;
  end if;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;
create trigger user_profiles_protect_admin before update or delete on user_profiles
  for each row execute function protect_admin_invariants();

-- Global (null firm_client_id) audit events become visible to admins in-app.
alter policy audit_log_read on audit_log using (app_has_client(firm_client_id) or app_is_admin());

revoke execute on function submit_for_review(uuid) from anon, public;
revoke execute on function request_changes(uuid, text) from anon, public;
revoke execute on function log_admin_event(text, text, uuid, uuid, jsonb) from anon, public;
grant execute on function submit_for_review(uuid) to authenticated, service_role;
grant execute on function request_changes(uuid, text) to authenticated, service_role;
grant execute on function log_admin_event(text, text, uuid, uuid, jsonb) to authenticated, service_role;
