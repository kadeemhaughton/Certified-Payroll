-- Address Phase 2 adversarial-review findings.

-- A new payroll must start as a clean draft. payrolls_write_guard only covers
-- UPDATE, so review_state/submitted_by/submitted_at (and computed_json/status)
-- could otherwise be preset at INSERT via PostgREST, letting certification skip
-- the submit_for_review handoff and its audit entry. Force the fresh-draft state
-- on insert; all transitions still go through the workflow/certify functions.
create or replace function payrolls_insert_defaults() returns trigger
  language plpgsql set search_path = public as $$
begin
  NEW.status := 'draft';
  NEW.review_state := 'preparing';
  NEW.submitted_by := null;
  NEW.submitted_at := null;
  NEW.review_note := null;
  NEW.computed_json := null;
  NEW.certified_by := null;
  NEW.certified_at := null;
  return NEW;
end;
$$;
create trigger payrolls_insert_defaults before insert on payrolls
  for each row execute function payrolls_insert_defaults();

-- The QBO account mapping routes money (which GL accounts the certified entry
-- hits, including for the unattended weekly cron). Restrict writes to
-- onshore_approver/admin while keeping read for any assigned user.
drop policy qbo_account_mappings_rw on qbo_account_mappings;
create policy qbo_account_mappings_read on qbo_account_mappings for select to authenticated
  using (app_has_client(firm_client_id));
create policy qbo_account_mappings_write on qbo_account_mappings for all to authenticated
  using (app_has_client(firm_client_id) and (app_user_role() = 'onshore_approver' or app_is_admin()))
  with check (app_has_client(firm_client_id) and (app_user_role() = 'onshore_approver' or app_is_admin()));

-- Lock the flag row during approval/rejection so a flag can be acted on once
-- (prevents concurrent double-approval producing duplicate determinations).
create or replace function approve_regulatory_flag(p_flag_id uuid) returns determinations
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_flag regulatory_watch_flags;
  v_prior_version integer;
  v_new determinations;
  v_inc jsonb;
  v_i integer := 1;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select role into v_role from user_profiles where id = v_uid;
  if v_role is null or v_role not in ('onshore_approver', 'admin') then
    raise exception 'only an onshore_approver may approve a determination';
  end if;
  select * into v_flag from regulatory_watch_flags where id = p_flag_id for update;
  if v_flag.id is null then raise exception 'flag not found'; end if;
  if v_flag.status <> 'pending' then raise exception 'flag is not pending'; end if;
  if v_flag.proposed_base_rate_cents is null or v_flag.proposed_fringe_rate_cents is null or v_flag.proposed_effective_on is null then
    raise exception 'flag is missing proposed rate or effective date';
  end if;

  select version into v_prior_version from determinations where id = v_flag.in_force_determination_id;

  insert into determinations (
    craft, classification, county, det_code, effective_on, expires_on,
    base_rate_cents, fringe_rate_cents, ot_rule_json, predetermined_increases_json,
    source_url, version, supersedes_id
  ) values (
    v_flag.craft, v_flag.classification, v_flag.county, v_flag.det_code,
    v_flag.proposed_effective_on, v_flag.proposed_expires_on,
    v_flag.proposed_base_rate_cents, v_flag.proposed_fringe_rate_cents,
    v_flag.proposed_ot_rule_json, v_flag.proposed_predetermined_increases_json,
    v_flag.source_url, coalesce(v_prior_version, 0) + 1, v_flag.in_force_determination_id
  ) returning * into v_new;

  if v_flag.in_force_determination_id is not null then
    update determinations set expires_on = v_flag.proposed_effective_on
      where id = v_flag.in_force_determination_id and (expires_on is null or expires_on > v_flag.proposed_effective_on);
  end if;

  if v_flag.proposed_predetermined_increases_json is not null
     and jsonb_typeof(v_flag.proposed_predetermined_increases_json) = 'array' then
    for v_inc in select value from jsonb_array_elements(v_flag.proposed_predetermined_increases_json) as t(value) loop
      if (v_inc ->> 'effective_on') is not null then
        insert into determinations (
          craft, classification, county, det_code, effective_on,
          base_rate_cents, fringe_rate_cents, ot_rule_json, source_url, version, supersedes_id
        ) values (
          v_flag.craft, v_flag.classification, v_flag.county, v_flag.det_code,
          (v_inc ->> 'effective_on')::date,
          coalesce((v_inc ->> 'base_rate_cents')::integer, v_flag.proposed_base_rate_cents),
          coalesce((v_inc ->> 'fringe_rate_cents')::integer, v_flag.proposed_fringe_rate_cents),
          v_flag.proposed_ot_rule_json, v_flag.source_url, coalesce(v_prior_version, 0) + 1 + v_i, v_new.id
        );
        v_i := v_i + 1;
      end if;
    end loop;
  end if;

  update regulatory_watch_flags
    set status = 'approved', reviewed_by = v_uid, reviewed_at = now(), resulting_determination_id = v_new.id
    where id = p_flag_id;

  insert into audit_log (actor, action, entity, entity_id, firm_client_id, after_json)
    values (v_uid, 'determination_approved', 'determination', v_new.id, null,
            jsonb_build_object('flag_id', p_flag_id, 'craft', v_flag.craft, 'county', v_flag.county,
                               'effective_on', v_flag.proposed_effective_on,
                               'base_rate_cents', v_flag.proposed_base_rate_cents,
                               'fringe_rate_cents', v_flag.proposed_fringe_rate_cents));
  return v_new;
end;
$$;

create or replace function reject_regulatory_flag(p_flag_id uuid, p_reason text) returns regulatory_watch_flags
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_flag regulatory_watch_flags;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select role into v_role from user_profiles where id = v_uid;
  if v_role is null or v_role not in ('onshore_approver', 'admin') then
    raise exception 'only an onshore_approver may reject a determination';
  end if;
  select * into v_flag from regulatory_watch_flags where id = p_flag_id for update;
  if v_flag.id is null then raise exception 'flag not found'; end if;
  if v_flag.status <> 'pending' then raise exception 'flag is not pending'; end if;
  update regulatory_watch_flags
    set status = 'rejected', reject_reason = p_reason, reviewed_by = v_uid, reviewed_at = now()
    where id = p_flag_id returning * into v_flag;
  insert into audit_log (actor, action, entity, entity_id, firm_client_id, after_json)
    values (v_uid, 'determination_rejected', 'determination', p_flag_id, null, jsonb_build_object('reason', p_reason));
  return v_flag;
end;
$$;
