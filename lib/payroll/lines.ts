// Shared write path for adding a worker line to a DRAFT payroll, used by both the
// add-worker route and the timesheet import route. The money is never set here:
// the line stores the resolved determination_id and the raw hours, and
// computePayroll derives every figure from the determination's stored cents, so
// a line added this way ties out through the engine exactly like any other.
//
// Certified payrolls are protected at the database level (freeze_certified_lines
// blocks inserts once computed_json is set); this helper also checks status up
// front to return a clean 409 instead of a trigger error.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/database.types';

type DbClient = SupabaseClient<Database>;

export interface NewLineInput {
  name: string;
  classification: string;
  ssnLast4?: string;
  days: number[];
}

export type CreateLineResult =
  | { ok: true; lineId: string; determinationId: string | null }
  | { ok: false; status: number; error: string };

function norm(s: string): string {
  return s.trim().toLowerCase();
}

type DeterminationRow = Database['public']['Tables']['determinations']['Row'];

// Pure selection of the in-force determination for a classification as of a week:
// the row with the greatest effective_on that is on or before the week AND has
// not expired (expires_on null, or after the week), breaking an effective_on tie
// by the greatest version so a same-effective-date corrected reissue wins over
// the row it superseded. Matches on the classification label or the craft. This
// mirrors how approve_regulatory_flag supersedes a prior row (it sets the prior
// expires_on to the new effective date), so an expired/superseded rate is never
// bound to a line. Null (not guessed) when none is in force.
export function selectInForceDeterminationRow(
  rows: DeterminationRow[],
  classification: string,
  weekEnding: string,
): DeterminationRow | null {
  const want = norm(classification);
  let best: DeterminationRow | null = null;
  for (const d of rows) {
    if (d.effective_on > weekEnding) continue;
    if (d.expires_on !== null && d.expires_on <= weekEnding) continue; // expired / superseded
    if (norm(d.classification) !== want && norm(d.craft) !== want) continue;
    if (
      best === null ||
      d.effective_on > best.effective_on ||
      (d.effective_on === best.effective_on && d.version > best.version)
    ) {
      best = d;
    }
  }
  return best;
}

// The determination the engine would apply for a classification on this project.
// The line is still created when none is in force (determinationId null) so the
// preparer can correct the classification; the engine then flags the zero-rate
// line (missing_rate) and certification is blocked until it resolves.
export async function resolveDeterminationId(
  supabase: DbClient,
  classification: string,
  county: string,
  weekEnding: string,
): Promise<string | null> {
  if (!county) return null;
  const { data } = await supabase
    .from('determinations')
    .select('*')
    .eq('county', county)
    .order('effective_on', { ascending: false })
    .order('version', { ascending: false });
  return selectInForceDeterminationRow(data ?? [], classification, weekEnding)?.id ?? null;
}

export async function createPayrollLine(
  supabase: DbClient,
  payrollId: string,
  line: NewLineInput,
): Promise<CreateLineResult> {
  const { data: payroll } = await supabase
    .from('payrolls')
    .select('id, status, review_state, week_ending, project_id')
    .eq('id', payrollId)
    .maybeSingle();
  if (!payroll) return { ok: false, status: 404, error: 'payroll not found or not accessible' };
  if (payroll.status !== 'draft') return { ok: false, status: 409, error: 'only a draft payroll can be edited' };
  if (payroll.review_state === 'submitted') {
    return { ok: false, status: 409, error: 'payroll is submitted for review; it is locked until the approver acts' };
  }

  const { data: project } = await supabase
    .from('projects')
    .select('id, county, firm_client_id')
    .eq('id', payroll.project_id)
    .maybeSingle();
  if (!project) return { ok: false, status: 404, error: 'project not found' };

  const name = (line.name ?? '').trim();
  if (!name) return { ok: false, status: 400, error: 'worker name is required' };
  const classification = (line.classification ?? '').trim();
  if (!classification) return { ok: false, status: 400, error: 'classification is required' };
  const ssn = (line.ssnLast4 ?? '').trim();
  if (ssn && !/^[0-9]{4}$/.test(ssn)) return { ok: false, status: 400, error: 'ssnLast4 must be exactly four digits' };

  const src = Array.isArray(line.days) ? line.days : [];
  const days: number[] = [];
  for (let i = 0; i < 7; i++) {
    const v = Number(src[i] ?? 0);
    days.push(!Number.isFinite(v) || v < 0 ? 0 : Math.min(24, v));
  }

  const determinationId = await resolveDeterminationId(
    supabase,
    classification,
    project.county ?? '',
    payroll.week_ending,
  );

  // Find-or-create the worker within this client (names are not unique, so match
  // on the client + exact name and reuse; otherwise insert with SSN last four).
  let workerId: string;
  const { data: existing } = await supabase
    .from('workers')
    .select('id')
    .eq('firm_client_id', project.firm_client_id)
    .eq('name', name)
    .limit(1);
  if (existing && existing.length > 0) {
    workerId = existing[0].id;
  } else {
    const ins = await supabase
      .from('workers')
      .insert({
        firm_client_id: project.firm_client_id,
        name,
        ssn_last4: ssn || null,
        default_classification: classification,
      })
      .select('id')
      .single();
    if (ins.error || !ins.data) return { ok: false, status: 403, error: ins.error?.message ?? 'could not create worker' };
    workerId = ins.data.id;
  }

  const lineIns = await supabase
    .from('payroll_lines')
    .insert({
      payroll_id: payrollId,
      worker_id: workerId,
      classification,
      determination_id: determinationId,
      hours_by_day_json: days,
    })
    .select('id')
    .single();
  if (lineIns.error || !lineIns.data) {
    return { ok: false, status: 403, error: lineIns.error?.message ?? 'could not add the line' };
  }
  return { ok: true, lineId: lineIns.data.id, determinationId };
}
