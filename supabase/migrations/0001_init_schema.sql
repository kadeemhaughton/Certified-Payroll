-- Plumbline schema (spec section 3). Row-Level Security scopes every row to a
-- firm_client_id; a user sees only the clients they are assigned to. Money is
-- stored in integer cents (determination rates as *_rate_cents) to match the
-- engine. Certification is forced through certify_payroll(); certified payrolls
-- are immutable and audit_log is append-only, all enforced in the database.

create extension if not exists pgcrypto;

-- Enums -------------------------------------------------------------------
create type user_role as enum ('offshore_preparer', 'onshore_approver', 'admin');
create type project_status as enum ('active', 'flag', 'closeout', 'archived');
create type payroll_status as enum ('draft', 'certified', 'lcp_review', 'filed');
create type export_format as enum ('lcptracker_csv', 'dir_ecpr_xml', 'wh347');
create type audit_status as enum ('open', 'closed');

-- Core tables -------------------------------------------------------------
create table firm_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text,
  pwcr_number text,
  qbo_realm_id text,
  created_at timestamptz not null default now()
);

create table user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  role user_role not null default 'offshore_preparer',
  created_at timestamptz not null default now()
);

create table user_firm_clients (
  user_id uuid not null references auth.users (id) on delete cascade,
  firm_client_id uuid not null references firm_clients (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, firm_client_id)
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  firm_client_id uuid not null references firm_clients (id) on delete cascade,
  name text not null,
  awarding_body text,
  county text,
  dir_project_id text,
  status project_status not null default 'active',
  bid_advertised_on date,
  created_at timestamptz not null default now()
);

create table determinations (
  id uuid primary key default gen_random_uuid(),
  craft text not null,
  classification text not null,
  county text not null,
  det_code text,
  effective_on date not null,
  expires_on date,
  base_rate_cents integer not null,
  fringe_rate_cents integer not null,
  ot_rule_json jsonb,
  predetermined_increases_json jsonb,
  source_url text,
  content_hash text,
  parsed_by text,
  version integer not null default 1,
  created_at timestamptz not null default now()
);

create table workers (
  id uuid primary key default gen_random_uuid(),
  firm_client_id uuid not null references firm_clients (id) on delete cascade,
  name text not null,
  ssn_last4 text check (ssn_last4 ~ '^[0-9]{4}$'),
  default_classification text,
  created_at timestamptz not null default now()
);

create table payrolls (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  week_ending date not null,
  payroll_number integer not null,
  status payroll_status not null default 'draft',
  computed_json jsonb,
  certified_by uuid references auth.users (id),
  certified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (project_id, payroll_number)
);

create table payroll_lines (
  id uuid primary key default gen_random_uuid(),
  payroll_id uuid not null references payrolls (id) on delete cascade,
  worker_id uuid references workers (id),
  classification text not null,
  determination_id uuid references determinations (id),
  hours_by_day_json jsonb not null,
  computed_json jsonb,
  created_at timestamptz not null default now()
);

create table cpr_exports (
  id uuid primary key default gen_random_uuid(),
  payroll_id uuid not null references payrolls (id) on delete cascade,
  format export_format not null,
  storage_path text,
  created_at timestamptz not null default now()
);

create table rules (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  version integer not null default 1,
  effective_on date not null,
  description text,
  source text,
  params_json jsonb,
  created_at timestamptz not null default now()
);

create table audit_requests (
  id uuid primary key default gen_random_uuid(),
  firm_client_id uuid not null references firm_clients (id) on delete cascade,
  project_id uuid references projects (id) on delete set null,
  from_party text,
  request_text text,
  received_on date,
  due_on date,
  status audit_status not null default 'open',
  response_path text,
  created_at timestamptz not null default now()
);

create table qbo_connections (
  firm_client_id uuid primary key references firm_clients (id) on delete cascade,
  realm_id text,
  access_token_enc text,
  refresh_token_enc text,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create table ai_runs (
  id uuid primary key default gen_random_uuid(),
  feature text not null,
  input_ref text,
  model text,
  provider text,
  output_json jsonb,
  confidence numeric,
  reviewed_by uuid references auth.users (id),
  accepted boolean,
  firm_client_id uuid references firm_clients (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor uuid,
  action text not null,
  entity text not null,
  entity_id uuid,
  firm_client_id uuid,
  before_json jsonb,
  after_json jsonb,
  at timestamptz not null default now()
);

-- Indexes -----------------------------------------------------------------
create index idx_projects_firm on projects (firm_client_id);
create index idx_workers_firm on workers (firm_client_id);
create index idx_payrolls_project on payrolls (project_id);
create index idx_payroll_lines_payroll on payroll_lines (payroll_id);
create index idx_cpr_exports_payroll on cpr_exports (payroll_id);
create index idx_audit_requests_firm on audit_requests (firm_client_id);
create index idx_audit_log_firm on audit_log (firm_client_id);
create index idx_ai_runs_firm on ai_runs (firm_client_id);
create index idx_determinations_lookup on determinations (craft, county, effective_on);
create index idx_user_firm_clients_user on user_firm_clients (user_id);

-- Helper functions (SECURITY DEFINER with a pinned search_path, to avoid RLS
-- recursion when policies need to read assignment tables) -------------------
create or replace function app_user_role() returns user_role
  language sql stable security definer set search_path = public as $$
  select role from user_profiles where id = auth.uid();
$$;

create or replace function app_is_admin() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from user_profiles where id = auth.uid()), false);
$$;

create or replace function app_has_client(fc uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select app_is_admin() or exists (
    select 1 from user_firm_clients
    where user_id = auth.uid() and firm_client_id = fc
  );
$$;

-- Row-Level Security ------------------------------------------------------
alter table firm_clients enable row level security;
alter table user_profiles enable row level security;
alter table user_firm_clients enable row level security;
alter table projects enable row level security;
alter table determinations enable row level security;
alter table workers enable row level security;
alter table payrolls enable row level security;
alter table payroll_lines enable row level security;
alter table cpr_exports enable row level security;
alter table rules enable row level security;
alter table audit_requests enable row level security;
alter table qbo_connections enable row level security;
alter table ai_runs enable row level security;
alter table audit_log enable row level security;

create policy firm_clients_read on firm_clients for select to authenticated
  using (app_has_client(id));
create policy firm_clients_admin_write on firm_clients for all to authenticated
  using (app_is_admin()) with check (app_is_admin());

create policy user_profiles_self_read on user_profiles for select to authenticated
  using (id = auth.uid() or app_is_admin());
create policy user_profiles_admin_write on user_profiles for all to authenticated
  using (app_is_admin()) with check (app_is_admin());

create policy ufc_self_read on user_firm_clients for select to authenticated
  using (user_id = auth.uid() or app_is_admin());
create policy ufc_admin_write on user_firm_clients for all to authenticated
  using (app_is_admin()) with check (app_is_admin());

create policy projects_rw on projects for all to authenticated
  using (app_has_client(firm_client_id)) with check (app_has_client(firm_client_id));

create policy workers_rw on workers for all to authenticated
  using (app_has_client(firm_client_id)) with check (app_has_client(firm_client_id));

create policy determinations_read on determinations for select to authenticated using (true);
create policy rules_read on rules for select to authenticated using (true);

create policy payrolls_rw on payrolls for all to authenticated
  using (exists (select 1 from projects p where p.id = payrolls.project_id and app_has_client(p.firm_client_id)))
  with check (exists (select 1 from projects p where p.id = payrolls.project_id and app_has_client(p.firm_client_id)));

create policy payroll_lines_rw on payroll_lines for all to authenticated
  using (exists (
    select 1 from payrolls pr join projects p on p.id = pr.project_id
    where pr.id = payroll_lines.payroll_id and app_has_client(p.firm_client_id)))
  with check (exists (
    select 1 from payrolls pr join projects p on p.id = pr.project_id
    where pr.id = payroll_lines.payroll_id and app_has_client(p.firm_client_id)));

create policy cpr_exports_rw on cpr_exports for all to authenticated
  using (exists (
    select 1 from payrolls pr join projects p on p.id = pr.project_id
    where pr.id = cpr_exports.payroll_id and app_has_client(p.firm_client_id)))
  with check (exists (
    select 1 from payrolls pr join projects p on p.id = pr.project_id
    where pr.id = cpr_exports.payroll_id and app_has_client(p.firm_client_id)));

create policy audit_requests_rw on audit_requests for all to authenticated
  using (app_has_client(firm_client_id)) with check (app_has_client(firm_client_id));

create policy qbo_connections_rw on qbo_connections for all to authenticated
  using (app_has_client(firm_client_id)) with check (app_has_client(firm_client_id));

create policy ai_runs_rw on ai_runs for all to authenticated
  using (firm_client_id is not null and app_has_client(firm_client_id))
  with check (firm_client_id is not null and app_has_client(firm_client_id));

-- audit_log: assigned users (and admins) may read; nobody may write directly.
-- Inserts happen only via certify_payroll() and the server's service role.
create policy audit_log_read on audit_log for select to authenticated
  using (app_has_client(firm_client_id));

-- Immutability + certification gate on payrolls ---------------------------
create or replace function payrolls_write_guard() returns trigger
  language plpgsql as $$
declare
  certifying boolean := coalesce(current_setting('plumbline.certifying', true), '') = 'on';
begin
  -- Once certified (computed_json set), the snapshot and header are frozen.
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
  -- Certification and the computed_json snapshot may only come from certify_payroll().
  if not certifying then
    if NEW.status = 'certified' and OLD.status is distinct from 'certified' then
      raise exception 'certification must go through certify_payroll()';
    end if;
    if OLD.computed_json is null and NEW.computed_json is not null then
      raise exception 'computed_json may only be set by certify_payroll()';
    end if;
  end if;
  return NEW;
end;
$$;
create trigger payrolls_write_guard before update on payrolls
  for each row execute function payrolls_write_guard();

-- Lines of a certified payroll are immutable.
create or replace function freeze_certified_lines() returns trigger
  language plpgsql as $$
declare
  parent_computed jsonb;
begin
  select computed_json into parent_computed from payrolls
    where id = coalesce(NEW.payroll_id, OLD.payroll_id);
  if parent_computed is not null then
    raise exception 'the lines of a certified payroll are immutable';
  end if;
  return coalesce(NEW, OLD);
end;
$$;
create trigger payroll_lines_freeze before insert or update or delete on payroll_lines
  for each row execute function freeze_certified_lines();

-- audit_log is strictly append-only, even for the table owner.
create or replace function audit_log_no_mutation() returns trigger
  language plpgsql as $$
begin
  raise exception 'audit_log is append-only';
end;
$$;
create trigger audit_log_block_update before update on audit_log
  for each row execute function audit_log_no_mutation();
create trigger audit_log_block_delete before delete on audit_log
  for each row execute function audit_log_no_mutation();

-- Certification: onshore_approver (or admin) only, atomic with the audit_log
-- entry and the immutable computed_json snapshot ---------------------------
create or replace function certify_payroll(p_payroll_id uuid, p_computed jsonb)
  returns payrolls
  language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_fc uuid;
  v_payroll payrolls;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select role into v_role from user_profiles where id = v_uid;
  if v_role is null or v_role not in ('onshore_approver', 'admin') then
    raise exception 'only an onshore_approver may certify a payroll';
  end if;

  select p.firm_client_id into v_fc
    from payrolls pr join projects p on p.id = pr.project_id
    where pr.id = p_payroll_id;
  if v_fc is null then
    raise exception 'payroll not found';
  end if;
  if not app_has_client(v_fc) then
    raise exception 'not assigned to this client';
  end if;

  select * into v_payroll from payrolls where id = p_payroll_id;
  if v_payroll.status <> 'draft' then
    raise exception 'payroll is not in draft status (currently %)', v_payroll.status;
  end if;

  perform set_config('plumbline.certifying', 'on', true);

  update payrolls
    set status = 'certified',
        computed_json = p_computed,
        certified_by = v_uid,
        certified_at = now()
    where id = p_payroll_id
    returning * into v_payroll;

  insert into audit_log (actor, action, entity, entity_id, firm_client_id, before_json, after_json)
    values (
      v_uid, 'certify', 'payroll', p_payroll_id, v_fc,
      jsonb_build_object('status', 'draft'),
      jsonb_build_object('status', 'certified', 'grossCents', p_computed #> '{totals,grossCents}')
    );

  return v_payroll;
end;
$$;

-- Grants (RLS remains the row-level gate) ---------------------------------
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to authenticated, service_role;
