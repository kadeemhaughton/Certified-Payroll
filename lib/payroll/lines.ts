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

// The determination the engine would apply for a classification on this project:
// the newest row for the project county whose effective date is on or before the
// week ending, matching the classification label or the craft. Null (not
// guessed) when none is in force; the line is still created so the preparer can
// correct the classification, and the engine computes zero pay until a rate
// exists.
export async function resolveDeterminationId(
  supabase: DbClient,
  classification: string,
  county: string,
  weekEnding: string,
): Promise<string | null> {
  if (!county) return null;
  const { data } = await supabase.from('determinations').select('*').eq('county', county);
  let best: Database['public']['Tables']['determinations']['Row'] | null = null;
  for (const d of data ?? []) {
    if (d.effective_on > weekEnding) continue;
    const match = norm(d.classification) === norm(classification) || norm(d.craft) === norm(classification);
    if (!match) continue;
    if (best === null || d.effective_on > best.effective_on) best = d;
  }
  return best?.id ?? null;
}

export async function createPayrollLine(
  supabase: DbClient,
  payrollId: string,
  line: NewLineInput,
): Promise<CreateLineResult> {
  const { data: payroll } = await supabase
    .from('payrolls')
    .select('id, status, week_ending, project_id')
    .eq('id', payrollId)
    .maybeSingle();
  if (!payroll) return { ok: false, status: 404, error: 'payroll not found or not accessible' };
  if (payroll.status !== 'draft') return { ok: false, status: 409, error: 'only a draft payroll can be edited' };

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
