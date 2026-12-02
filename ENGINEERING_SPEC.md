# Plumbline, Engineering Specification

Certified payroll and public works compliance for a California accounting firm's
offshore team. This spec is the north-star for the Claude Code build. The
prototype (single-file `index.html`) is the UI and behavior reference; this
document says how to turn it into a hosted product on **Vercel** (frontend plus
serverless API) with **Supabase** (Postgres, Auth, Row-Level Security, Storage).

The product's scope is deliberately narrow: the four certified-payroll
compliance responsibilities, plus a QuickBooks Online connector that job-costs
the certified payroll. It is not a general bookkeeping system.

---

## 1. Guiding principles

1. **Deterministic core, AI edge.** The compliance math and rules are plain,
   tested code and the source of truth. AI only touches unstructured or
   judgment-heavy inputs. A model never decides a wage, an overtime split, or a
   certification.
2. **Human in the loop before anything leaves the system.** AI drafts, parses,
   classifies, and explains. A person reviews and approves every CPR before it
   is certified or filed. A CPR is signed under penalty of perjury, so this
   boundary is a hard requirement, not a preference.
3. **Provider-agnostic AI.** Every AI call goes through one internal interface
   so the model vendor is a config value (OpenAI, Google, Anthropic, or a
   self-hosted open model). No feature is hardwired to one provider, and each
   AI feature has a documented non-AI fallback.
4. **Data minimization.** Store only the last four of any SSN. Never send full
   SSNs or more PII than a task needs to any model. Prefer a no-training or
   business-associate arrangement, or a self-hosted model, for anything that
   touches worker data.
5. **Everything is versioned with an effective date.** Wage determinations and
   compliance rules are rows with effective dates, never hardcoded constants.
   The engine applies whichever version was in force for the pay period.

---

## 2. Architecture

```
Browser (Next.js app on Vercel)
  |  calls /api/* (Vercel serverless functions)
  v
API layer (Next.js route handlers)
  |- compliance engine (pure TS, server-side, unit-tested)
  |- AI gateway (provider-agnostic) ---> OpenAI | Google | Anthropic | self-hosted
  |- integrations: QuickBooks Online (Intuit API), LCPtracker (file), DIR eCPR (XML)
  v
Supabase: Postgres (+ RLS per firm client), Auth, Storage (uploaded files, generated docs)
Vercel Cron ---> /api/jobs/regulatory-watch (scheduled determination + rate pulls)
```

- **Frontend:** Next.js (App Router) on Vercel. Port the prototype's views:
  Dashboard, Certified payroll, Compliance, Integrations, Wage rates. The
  prototype's markup and interactions are the design reference.
- **Auth:** Supabase Auth. Roles: `offshore_preparer`, `onshore_approver`,
  `admin`. Approval and certification are restricted to `onshore_approver`.
- **Isolation:** Supabase RLS so every row is scoped to a `firm_client_id` and a
  user only sees clients they are assigned to.
- **Secrets:** all provider keys, Intuit client secret, and tokens live in
  Vercel environment variables and Supabase, never in the client bundle.

---

## 3. Data model (Postgres)

```
firm_clients      (id, name, type, pwcr_number, qbo_realm_id, created_at)
projects          (id, firm_client_id -> firm_clients, name, awarding_body,
                   county, dir_project_id, status, bid_advertised_on)
determinations    (id, craft, classification, county, det_code, effective_on,
                   expires_on, base_rate, fringe_rate, ot_rule_json,
                   predetermined_increases_json, source_url, parsed_by, version)
workers           (id, firm_client_id, name, ssn_last4, default_classification)
payrolls          (id, project_id, week_ending, payroll_number, status
                   [draft|certified|lcp_review|filed], certified_by, certified_at)
payroll_lines     (id, payroll_id, worker_id, classification, determination_id,
                   hours_by_day_json, computed_json [st/ot/dt, pays, gross])
cpr_exports       (id, payroll_id, format [lcptracker_csv|dir_ecpr_xml|wh347],
                   storage_path, created_at)
rules             (id, key, version, effective_on, description, source, params_json)
audit_requests    (id, firm_client_id, project_id, from_party, request_text,
                   received_on, due_on, status [open|closed], response_path)
qbo_connections   (firm_client_id, realm_id, access_token_enc, refresh_token_enc,
                   expires_at)
ai_runs           (id, feature, input_ref, model, provider, output_json,
                   confidence, reviewed_by, accepted [bool], created_at)
audit_log         (id, actor, action, entity, entity_id, before_json, after_json, at)
```

Notes:
- `hours_by_day_json`: `[mon,tue,wed,thu,fri,sat,sun]` of hours.
- `computed_json`: cache the engine output so a certified CPR is immutable even
  if rates later change.
- `ai_runs` logs every model call for traceability and to show what a human
  accepted or overrode.
- `audit_log` is append-only; certification and filing must write to it.

---

## 4. The compliance engine (port from the prototype)

Keep these as pure functions in `/lib/engine.ts`, server-side, with unit tests.
They already pass against hand-worked answers. The California rules:

- **Daily overtime:** first 8 h/day straight; hours 9 to 12 at 1.5x the base
  rate; hours beyond 12 at 2x. (Saturday, Sunday, and holiday premiums come from
  the determination's `ot_rule_json`.)
- **Fringe:** paid at straight value on every hour, overtime included.
  `total_prevailing = base + fringe`.
- **Overtime pay** multiplies the base only: `ot_pay = ot_hours * base * 1.5`,
  `dt_pay = dt_hours * base * 2`.
- **Fringe credit (Labor Code 1773.1, as amended by AB 889, Ch. 626, Stats. 2025,
  eff. 2026-01-01):** `credit = total_annual_employer_contributions / total_hours`
  where total hours span public and private work, per worker, recalculated at
  least yearly; the contractor bears the burden of proof. Any shortfall against
  the required fringe is cash in lieu. (Method per secondary DIR/industry
  guidance; confirm against the enacted statute.)
- **Apprentice ratio:** at least one apprentice straight-time hour per five
  journeyman straight-time hours, per craft (Labor Code 1777.5, 8 CCR 230.1).
- **Overtime scope:** the engine applies the Labor Code 1815 daily rule (1.5x
  over 8h, 2x over 12h, on the basic rate excluding fringe). Hours over 40 in the
  week, the seventh-consecutive-day premium, and any Saturday/Sunday/holiday
  premium are governed by the applicable determination's overtime schedule and
  are flagged for human confirmation, not computed.
- **Late-record penalty:** `$100 * workers * days_late` per worker per calendar
  day, the Labor Code 1776 reference figure for failure to produce records within
  10 days (distinct from the 1775 underpayment and 1771.4 e-filing penalties).

Golden tests (must stay green): a carpenter at base 45 / fringe 30 working
8,8,10,8,8 grosses 3195.00; a 14-hour day at 45/30 includes 2 h of double time;
40000 / 2000 with a required fringe of 30 yields a 10.00/hr shortfall.

---

## 5. API routes (Next.js handlers on Vercel)

```
POST /api/payroll/:id/validate     -> run engine, return flags (deterministic)
POST /api/payroll/:id/certify       -> onshore_approver only; writes audit_log
POST /api/exports/lcptracker        -> build upload CSV, store, return path
POST /api/exports/ecpr              -> build DIR eCPR XML v2, store, return path
POST /api/exports/wh347             -> build federal WH-347
POST /api/qbo/connect               -> Intuit OAuth start
GET  /api/qbo/callback              -> OAuth callback, store tokens (encrypted)
POST /api/qbo/post-journal          -> post the weekly job-costed journal entry
POST /api/ai/ingest-timesheet       -> feature 1 (see below)
POST /api/ai/classify               -> feature 2
POST /api/ai/parse-determination    -> feature 3
POST /api/ai/explain-validation     -> feature 4
POST /api/ai/draft-audit-response   -> feature 5
GET  /api/jobs/regulatory-watch     -> Vercel Cron, pulls DIR + SAM, diffs, flags
```

---

## 6. The five AI features

Every feature posts through the AI gateway (section 7), writes an `ai_runs`
row, and returns a draft a human must accept. None writes a certified or filed
record directly.

### 6.1 Ingest any timesheet format
- **Input:** an uploaded PDF, image, or spreadsheet (Supabase Storage).
- **Model task:** vision plus language. Extract per-worker, per-day hours and a
  best-guess classification. Return structured rows plus a confidence per row.
- **Output schema:** `[{name, classification, hours_by_day[7], confidence}]`.
- **Human checkpoint:** show the extracted rows (prototype's timesheet preview);
  low-confidence rows flagged; nothing imported until the user confirms.
- **Non-AI fallback:** a plain OCR service (AWS Textract, Google Document AI,
  Tesseract) plus a per-contractor column-mapping template.

### 6.2 Draft worker classifications
- **Input:** free-text description of the work performed, plus county.
- **Model task:** map to a DIR classification and its determination rate; flag
  ambiguous cases.
- **Output schema:** `{classification, determination_id, confidence, rationale}`.
- **Human checkpoint:** the suggestion pre-fills the classification; the
  preparer confirms. The prototype uses a keyword matcher as the stand-in.
- **Non-AI fallback:** a maintained lookup table of task phrases to trades.

### 6.3 Parse determinations and detect changes
- **Input:** a DIR determination PDF (or the DIR feed), plus the stored version.
- **Model task:** extract base, fringe, the overtime rule, and predetermined
  increase dates (handle asterisks and footnotes), then diff against the stored
  determination and summarize what changed.
- **Output schema:** `{craft, county, base, fringe, ot_rule, predetermined[], diff}`.
- **Human checkpoint:** a reviewer approves before the new version becomes the
  rate in force; approval writes a `rules`/`determinations` row with an
  effective date and re-validates open payrolls.
- **Non-AI fallback:** deterministic parsers for the known DIR layout; the diff
  is pure once the fields are structured.
- **Schedule:** `/api/jobs/regulatory-watch` runs on Vercel Cron (the DIR issues
  general determinations Feb 22 and Aug 22; also poll SAM.gov for federal).

### 6.4 Explain failures and draft the fix
- **Input:** a payroll's validation flags (from the deterministic engine).
- **Model task:** restate each flag in plain English and propose a concrete fix.
- **Output schema:** `[{flag, explanation, suggested_fix}]`.
- **Human checkpoint:** the fix is a suggestion with an Apply action; the person
  decides. The explanation itself can be templated with no model at all.

### 6.5 Assemble audit responses
- **Input:** an `audit_requests` row plus the relevant payrolls.
- **Model task:** assemble the response package (CPRs, fringe backup, DAS-140 and
  DAS-142) and draft a cover note.
- **Output:** a document set in Storage plus drafted cover text.
- **Human checkpoint:** a person reviews and sends. Nothing is transmitted
  automatically. The 10-day Labor Code 1776 clock drives the due date.

---

## 7. Provider-agnostic AI gateway

One module, `/lib/ai/gateway.ts`, exposing a small interface the features call:

```ts
type AiTask = "vision_extract" | "classify" | "parse_determination"
            | "explain" | "draft";
interface AiRequest { task: AiTask; input: unknown; schema?: JSONSchema; }
interface AiResult  { output: unknown; confidence?: number; provider: string; model: string; }
async function runAi(req: AiRequest): Promise<AiResult>;
```

- The provider is chosen by env (`AI_PROVIDER`, `AI_MODEL`) with per-task
  overrides. Adapters implement a common `complete()` so swapping vendors is a
  config change.
- Enforce data minimization in the gateway: strip or mask PII (SSNs to last
  four) before the request leaves the server.
- Log every call to `ai_runs` with provider, model, and whether a human accepted
  the output.

---

## 8. Integrations

### QuickBooks Online (kept)
- Intuit OAuth 2.0. Store `access_token`, `refresh_token`, `realm_id` encrypted,
  server-side, per `firm_client`. Start in the Intuit sandbox (the user has a
  developer account); Intuit reviews the app before production.
- Job costing: Customer (awarding body) -> sub-customer (project); a Class per
  cost dimension (Public Works). Post the weekly payroll as a balanced
  `JournalEntry`: Dr 5110 job wages, Dr 5120 job fringe, Cr 2110 wages payable,
  Cr 2140 fringe payable, every line tagged to the sub-customer and class.
- Optional: push hours as `TimeActivity`.

### LCPtracker (file, not a connector)
- There is no self-serve LCPtracker API. Feed it with the upload spreadsheet in
  its template layout (the prototype's `buildLcpCsv` is the field set; confirm
  final column names against the template's Instructions tab or a Direct Payroll
  Interface mapping), or ride a preferred-provider connector. A prime approver
  reviews inside LCPtracker.

### DIR eCPR (XML)
- Generate the eCPR XML v2 (the prototype's `buildEcprXml` is the shape) and
  upload to the DIR portal. v1 retires Jan 13, 2027. WH-347 covers federal jobs.

### Government data sources (the system of record for rates and rules)

All wage and rule data is pulled from the official government publications, never
hand-keyed or guessed. The regulatory-watch cron job (section 5) fetches these on
schedule, the determination parser (feature 6.3) structures them, and each
becomes a versioned `determinations` / `rules` row carrying its `source_url`, a
content hash, and an `effective_on` date.

**California state and local public works, DIR Office of the Director - Research Unit:**
- General prevailing wage determinations index:
  `https://www.dir.ca.gov/OPRL/DPreWageDetermination.htm`. Issued twice a year,
  February 22 and August 22, effective about ten days later (March 3 or 4, and
  September 1). The applicable index is chosen by the project's
  `bid_advertised_on` date; superseded indexes and their date ranges are also
  published and must be retained for audits.
- Per craft and county determinations live under the cycle path, e.g.
  `https://www.dir.ca.gov/OPRL/2026-1/PWD/Determinations/` with Statewide,
  Northern, Southern, and county Subtrades pages. Newer cycles publish structured
  HTML tables (base, fringe, overtime, holidays, and `**` predetermined-increase
  markers with their dates); older cycles are PDFs, which the parser handles.
- Apprentice wage rates: `https://www.dir.ca.gov/OPRL/PWAppWage/PWAppWageStart.asp`.
  Division of Apprenticeship Standards: `https://www.dir.ca.gov/das/`.
- Pull method: fetch the current index, then the craft and county pages the
  firm's projects actually need; prefer the structured HTML, fall back to PDF
  parsing; capture base, fringe, the overtime rule, holidays, expiration, and any
  predetermined increase with its effective date.

**Federal Davis-Bacon, U.S. DOL on SAM.gov:**
- Wage determinations: `https://sam.gov/wage-determinations` (filter `index=dbra`
  by state and county). Davis-Bacon general determinations are county-by-county,
  carry no expiration, and are effective from their publication date; use the WD
  number written into the contract.
- Pull method: fetch the applicable county WD from SAM.gov using the SAM.gov data
  download or public API where available, otherwise a scheduled fetch of the
  published WD; store by WD number and revision.

**Government systems the app writes to or checks:**
- DIR eCPR portal for electronic certified payroll: `https://services.dir.ca.gov/pw`
  (upload the eCPR XML v2).
- DIR public works contractor registration (PWCR) lookup, to confirm a client's
  registration is current before they bid or work.

**Change detection:** store every fetched determination with a content hash and
effective date. The cron job compares the latest publication to the stored
version; a difference raises a regulatory-watch flag (feature 6.3) and, once a
human approves the new version, re-validates the open payrolls that use it. No
rate ever enters the engine without coming from one of these sources and passing
a human review.

---

## 9. Security and compliance

- RLS on every table by `firm_client_id`; approval and certification gated to
  `onshore_approver`.
- SSNs: store last four only; encrypt any sensitive columns at rest.
- No autonomous certification or filing: a human approves every CPR.
- Append-only `audit_log` on certify, export, file, QBO post, and rule changes.
- Keep a `computed_json` snapshot on certified payrolls so they are immutable.
- Aim for SOC 2 posture over time (LCPcertified is SOC 2 Type II, a competitor
  bar).

---

## 10. Phasing

1. **MVP (one firm client, end to end):** auth, data model, the engine, the
   Certified payroll flow (enter hours -> validate -> CPR -> LCPtracker CSV and
   eCPR XML), QuickBooks sandbox posting. Feature 2 (classify) and feature 4
   (explain) are cheap to include since they can run without a model at first.
2. **Multi-client and workflow:** roles and approval, the audit tracker
   (feature 5), the regulatory watch job (feature 3) on real DIR and SAM feeds,
   QuickBooks to production.
3. **Scale:** feature 1 (timesheet ingestion) with a real vision model,
   cross-book anomaly detection, more states and filing portals, reporting.

---

## 11. Testing

- Unit-test the engine against the golden cases in section 4; add cases from
  real determinations as they are parsed.
- Contract-test each AI feature's output schema so a provider swap can't break
  the UI.
- Snapshot-test the LCPtracker CSV and eCPR XML against known-good samples.

---

## 12. Environment variables (Vercel)

```
SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
AI_PROVIDER, AI_MODEL, AI_API_KEY            # swappable; per-task overrides allowed
INTUIT_CLIENT_ID, INTUIT_CLIENT_SECRET, INTUIT_REDIRECT_URI, INTUIT_ENV
ENCRYPTION_KEY                                # for token/PII column encryption
CRON_SECRET                                   # guards /api/jobs/*
```

---

## 13. Repo shape (suggested)

```
/app            Next.js routes and views (ported from the prototype)
/lib/engine.ts  pure compliance functions + tests
/lib/ai/        gateway.ts + provider adapters + per-feature prompts/schemas
/lib/integrations/ qbo.ts, lcptracker.ts, ecpr.ts, wh347.ts
/lib/db/        Supabase client, typed queries, RLS policies
/api            route handlers (see section 5)
/tests          engine golden tests, export snapshots, AI contract tests
```

Build the deterministic spine first (engine, data model, Certified payroll
flow, exports, QuickBooks). Add the AI gateway and features on top. Keep the
human-approval gate in front of every certify and file action from day one.
