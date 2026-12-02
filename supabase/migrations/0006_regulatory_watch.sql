-- Phase 2: regulatory watch. Deterministic, scheduled change-detection for
-- prevailing-wage determinations. Pending candidates live ONLY in
-- regulatory_watch_flags (never readable by the engine); in-force rates live
-- only in determinations. A government-sourced rate becomes in force only after
-- a human approves it through approve_regulatory_flag (onshore_approver/admin),
-- mirroring the certify_payroll gate. No authenticated write policy exists on the
-- new tables, so only the service-role cron and the approval function write them.

create type regwatch_status as enum ('pending', 'approved', 'rejected', 'superseded');

create table regulatory_fetches (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('dir', 'sam')),
  source_url text,
  scope jsonb,
  content_hash text not null,
  raw_text text,
  storage_path text,
  format text check (format in ('html', 'text', 'pdf', 'excel')),
  http_status integer,
  parse_shape_ok boolean not null default true,
  bytes integer,
  fetched_at timestamptz not null default now()
);
create index idx_regulatory_fetches_provider_hash on regulatory_fetches (provider, content_hash);
create index idx_regulatory_fetches_fetched_at on regulatory_fetches (fetched_at);

create table regulatory_watch_flags (
  id uuid primary key default gen_random_uuid(),
  fetch_id uuid references regulatory_fetches (id) on delete set null,
  provider text,
  status regwatch_status not null default 'pending',
  county text,
  craft text,
  classification text,
  det_code text,
  cycle_id text,
  wd_number text,
  wd_revision text,
  proposed_effective_on date,
  proposed_expires_on date,
  proposed_base_rate_cents integer,
  proposed_fringe_rate_cents integer,
  proposed_ot_rule_json jsonb,
  proposed_predetermined_increases_json jsonb,
  source_url text,
  content_hash text not null,
  in_force_determination_id uuid references determinations (id),
  diff_json jsonb,
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  reject_reason text,
  resulting_determination_id uuid references determinations (id)
);
create unique index idx_regwatch_flags_pending_hash on regulatory_watch_flags (content_hash) where status = 'pending';
create index idx_regwatch_flags_queue on regulatory_watch_flags (status, county, craft);

alter table determinations add column supersedes_id uuid references determinations (id);

alter table regulatory_fetches enable row level security;
alter table regulatory_watch_flags enable row level security;
create policy regulatory_fetches_read on regulatory_fetches for select to authenticated using (true);
create policy regulatory_watch_flags_read on regulatory_watch_flags for select to authenticated using (true);

-- Approve a pending flag: the ONLY authenticated path by which a government rate
-- becomes in force. Inserts the new in-force determinations row (and future-dated
-- rows for each predetermined increase), expires the prior version, and records
-- the decision. Re-validation of OPEN draft payrolls happens app-side after this.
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
  select * into v_flag from regulatory_watch_flags where id = p_flag_id;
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

  -- Expire the prior in-force version at the new effective date.
  if v_flag.in_force_determination_id is not null then
    update determinations set expires_on = v_flag.proposed_effective_on
      where id = v_flag.in_force_determination_id and (expires_on is null or expires_on > v_flag.proposed_effective_on);
  end if;

  -- Materialize each predetermined increase as its own future-effective row so
  -- the engine picks it up by effective date with no further human step.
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
  select * into v_flag from regulatory_watch_flags where id = p_flag_id;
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

insert into storage.buckets (id, name, public) values ('regwatch', 'regwatch', false)
  on conflict (id) do nothing;

revoke execute on function approve_regulatory_flag(uuid) from anon, public;
revoke execute on function reject_regulatory_flag(uuid, text) from anon, public;
grant execute on function approve_regulatory_flag(uuid) to authenticated, service_role;
grant execute on function reject_regulatory_flag(uuid, text) to authenticated, service_role;
