# Plumbline

Certified payroll and California public works compliance. Phase 1 is the
deterministic spine: the compliance engine, the data model with Row-Level
Security, the certified payroll flow (enter hours, validate, certify, render the
CPR), the LCPtracker and DIR eCPR exports, and the QuickBooks Online journal
entry. See `ENGINEERING_SPEC.md` for the full product scope and `index.html` for
the prototype the engine was ported from.

## Guiding principle

The engine in `lib/engine.ts` is the single source of truth for every number.
The CPR, the LCPtracker CSV, the DIR eCPR XML, the WH-347, and the QuickBooks
journal entry all derive from one engine snapshot. Nothing recomputes money
independently. Money is handled as integer cents with decimal.js and rounded
half-up at the line level, so summing rounded line amounts equals the reported
total with zero penny drift.

## Stack

- Next.js (App Router, TypeScript) on Vercel.
- Supabase: Postgres, Auth, Row-Level Security, Storage.
- decimal.js for money. No other runtime dependencies.
- Vitest for unit, tie-out, snapshot, and integration tests.

## Setup

1. Install dependencies:

```bash
npm install
```

2. Copy `.env.example` to `.env.local` and fill in the values. For local work you
   need at least the Supabase URL and the publishable (anon) key. The service
   role key, the Intuit keys, and `ENCRYPTION_KEY` are needed only for Storage
   persistence, user seeding, and QuickBooks.

3. Apply the database migrations in `supabase/migrations/` to your Supabase
   project (the Supabase CLI, or paste them into the SQL editor in order). They
   create the schema, the RLS policies, the `certify_payroll` function, the
   immutability and append-only triggers, and the `exports` Storage bucket.

4. Seed demo data:

```bash
# Domain data (clients, project, determinations, workers, a draft payroll):
#   run supabase/seed.sql in the Supabase SQL editor, or `supabase db reset`.

# Demo users (needs the service role key):
SUPABASE_SERVICE_ROLE_KEY=... npm run seed:users
```

5. Run the app:

```bash
npm run dev
```

## Demo accounts

All three use the password `Passw0rd!demo` (override with `SEED_PASSWORD` when
seeding).

| Email | Role | Can do |
| --- | --- | --- |
| `preparer@plumbline.test` | offshore_preparer | Enter hours, validate, export. Cannot certify. |
| `approver@plumbline.test` | onshore_approver | Everything the preparer can, plus certify. |
| `admin@plumbline.test` | admin | All clients; certify. |

The preparer and approver are assigned only to Harland Builders, so they do not
see the second client (Soleado). That is the RLS isolation the tests verify.

## Testing

```bash
npm test          # unit, tie-out, snapshot, and crypto tests (no network)
npm run typecheck # tsc --noEmit
```

The suites:

- `tests/engine.test.ts`: the ten golden cases from the spec, in cents, plus a
  no-penny-drift property test.
- `tests/tieout.test.ts`: the five tie-out invariants (CPR total equals the sum
  of line grosses equals the engine; the QuickBooks entry balances and its job
  debits equal gross with every line tagged; LCPtracker column sums equal the CPR
  totals; eCPR GrossWages sum equals gross; a certified snapshot is immune to a
  later rate change).
- `tests/exports.snapshot.test.ts`: known-good CSV and XML samples.
- `tests/crypto.test.ts`: AES-256-GCM token encryption round-trip.
- `tests/audit-clock.test.ts`: the Labor Code 1776 ten-day clock golden cases.
- `tests/regwatch.test.ts`: content hash, determination diff, DIR cycle selection,
  re-validation, the version-tolerant DIR/SAM parsers (with drift alerts), watch
  targets, and the QBO idempotency identifiers.
- `tests/rls.integration.test.ts`: runs against a live Supabase project when
  `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are set
  (otherwise skipped). Proves RLS isolation, the onshore_approver certification
  gate, certified-payroll immutability, and the audit entry, as the signed-in
  user through PostgREST. Run it with:

```bash
set -a && . ./.env.local && set +a && npx vitest run tests/rls.integration.test.ts
```

CI (`.github/workflows/ci.yml`) runs typecheck and `npm test` on every push and
pull request. The integration test skips without secrets, so CI stays green.

## Security and compliance

- RLS on every table, scoped by `firm_client_id`. A user sees only the clients
  they are assigned to (`user_firm_clients`); admins see all.
- Certification is forced through `certify_payroll`, which enforces the
  onshore_approver role, snapshots `computed_json`, and writes the audit entry
  atomically. A preparer calling it gets a database error.
- Certified payrolls are immutable: a trigger rejects any change to the
  `computed_json` snapshot or the header, and the lines are frozen.
- `audit_log` is strictly append-only: a trigger rejects UPDATE and DELETE even
  for a privileged connection.
- QuickBooks tokens are encrypted at rest (AES-256-GCM) per client.
- Data minimization: only the last four of an SSN is stored, and that is all the
  exports ever contain.

## QuickBooks Online

Set `INTUIT_CLIENT_ID`, `INTUIT_CLIENT_SECRET`, `INTUIT_REDIRECT_URI`,
`INTUIT_ENV=sandbox`, and `ENCRYPTION_KEY`. Connect a client from the
Integrations page. The weekly journal entry (debit 5110 job wages and 5120 job
fringe, credit 2110 wages payable and 2140 fringe payable, every line tagged to
the project sub-customer and the Public Works class) is built from the certified
snapshot. The post endpoint returns the balanced entry for inspection
(`dryRun`) when no connection or mapping is present.

## Repo shape

```
app/                 Next.js routes and views, plus /api route handlers
lib/engine.ts        pure compliance engine (single source of truth)
lib/money.ts         integer-cent money helpers (decimal.js)
lib/integrations/    lcptracker.ts, ecpr.ts, wh347.ts, qbo.ts
lib/db/              typed Supabase queries and generated types
lib/supabase/        browser, server, and service-role clients
supabase/migrations/ schema, RLS, functions, triggers
supabase/seed.sql    demo domain data
scripts/seed-users.mjs  demo users via the Auth admin API
tests/               engine, tie-out, snapshot, crypto, RLS integration
```

## Phase 2 (built)

Phase 2 adds the multi-client workflow and the regulatory spine, all preserving
the Phase 1 invariants (money tie-outs, certified-payroll immutability,
append-only `audit_log`, RLS client isolation, no invented rates).

- Roles and approval workflow. An explicit preparer to approver handoff modeled as
  a `review_state` (preparing, submitted, changes_requested) within `status=draft`,
  so the compliance milestones in `payroll_status` are unchanged. Certification now
  requires the payroll to have been submitted first. Submit and request-changes run
  through `SECURITY DEFINER` functions.
- Admin console (`/admin`, admin only). Manage users, roles, and client
  assignments. User creation uses the Supabase Auth admin API behind a mandatory
  server-side admin check; a database trigger keeps at least one admin; users are
  disabled, not deleted, to preserve the audit actor.
- Audit-request tracker (`/compliance`). The Labor Code 1776 ten-day clock, with
  create / close / attach-response flowing through `SECURITY DEFINER` functions and
  a write-guard so no state change skips the `audit_log`.
- Regulatory watch (`/regulatory-watch`). A daily Vercel cron pulls DIR OPRL
  (and SAM.gov where a WD is known), content-hashes and diffs against the in-force
  determination, and queues a pending flag. No rate goes into force until an
  onshore approver accepts it; approval re-validates the affected open draft
  payrolls. Parsers alert on format drift instead of emitting a wrong rate.
- QuickBooks production hardening. Posting is idempotent (one journal entry per
  payroll via a unique claim plus DocNumber reconciliation), certified-snapshot
  only, env-matched, token-refreshing, with a disconnect/revoke endpoint and a
  per-client account mapping. The money (`buildJournalEntry`) is unchanged.

### Decisions defaulted, pending your confirmation

Defaulted conservatively and isolated so a change is cheap:

- Labor Code 1776 clock = 10 calendar days (stricter, earlier deadline), isolated
  in `LC1776_RESPONSE_DAYS` with an injectable holiday calendar off by default.
  Calendar vs business days (and whether CCP 12a rolls a weekend/holiday deadline)
  is a legal question for counsel.
- Certification requires an explicit submit-for-review first, enforced in the
  database.
- The bid-date-to-cycle rule follows Labor Code 1773.2 (the determination in force
  when bids were advertised); near a cycle boundary it flags rather than guesses.
  Verify against the DIR Superseded index before unattended use.
- On approval, affected draft payrolls are flagged for re-review, not silently
  re-pointed.
- QuickBooks first-party vs multi-tenant affects only Intuit's review path, not the
  code. The weekly post runs as a cron gated to certified snapshots and the onshore
  approver.

New env vars: `INTUIT_MINORVERSION` (pinned Intuit minor version) and `CRON_SECRET`
(guards `/api/jobs/*`; Vercel injects the Authorization header when it is set).

## Phasing

Phase 1 and Phase 2 are built (see above). Phase 3 is next: the provider-agnostic
AI gateway and the five AI features (timesheet ingestion, classification,
determination parsing, failure explanation, audit-response assembly), each
returning a draft a human accepts, logged to `ai_runs`, with PII stripped before
any model call. The audit tracker's attach-response hook and the regulatory-watch
parsers are the seams those features plug into.
