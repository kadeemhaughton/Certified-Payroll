-- Phase 2: QuickBooks production hardening. buildJournalEntry and
-- journalEntryTotalsCents are unchanged (money still derives only from the engine
-- snapshot). This migration adds the anti-double-post claim table, the per-client
-- account mapping needed for an unattended weekly post, and env/reauth tracking so
-- sandbox tokens can never hit the production API.

create table qbo_journal_posts (
  id uuid primary key default gen_random_uuid(),
  firm_client_id uuid not null references firm_clients (id) on delete cascade,
  payroll_id uuid not null references payrolls (id) on delete cascade,
  realm_id text not null,
  doc_number text not null,
  status text not null default 'pending' check (status in ('pending', 'posted', 'failed')),
  qbo_entry_id text,
  qbo_sync_token text,
  request_id text not null,
  posted_gross_cents bigint,
  posted_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (payroll_id)
);
create index idx_qbo_journal_posts_client on qbo_journal_posts (firm_client_id);

alter table qbo_connections
  add column env text not null default 'sandbox' check (env in ('sandbox', 'production')),
  add column refresh_expires_at timestamptz,
  add column needs_reauth boolean not null default false;

-- Per-client (optionally per-project) chart-of-accounts mapping. Live-company IDs
-- must be re-captured in production; sandbox refs are meaningless there.
create table qbo_account_mappings (
  id uuid primary key default gen_random_uuid(),
  firm_client_id uuid not null references firm_clients (id) on delete cascade,
  project_id uuid references projects (id) on delete cascade,
  job_wages_account_ref text not null,
  job_fringe_account_ref text not null,
  wages_payable_account_ref text not null,
  fringe_payable_account_ref text not null,
  sub_customer_ref text not null,
  class_ref text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index idx_qbo_mapping_client_default on qbo_account_mappings (firm_client_id) where project_id is null;
create unique index idx_qbo_mapping_client_project on qbo_account_mappings (firm_client_id, project_id) where project_id is not null;

alter table qbo_journal_posts enable row level security;
alter table qbo_account_mappings enable row level security;
create policy qbo_journal_posts_read on qbo_journal_posts for select to authenticated using (app_has_client(firm_client_id));
create policy qbo_account_mappings_rw on qbo_account_mappings for all to authenticated
  using (app_has_client(firm_client_id)) with check (app_has_client(firm_client_id));

-- Re-apply table privileges so every Phase 2 table carries them (the 0001 grant
-- only covered tables that existed then); RLS remains the row-level gate.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
