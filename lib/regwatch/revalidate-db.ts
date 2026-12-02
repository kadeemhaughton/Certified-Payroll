// After a determination is approved, re-validate the OPEN (draft) payrolls that
// resolve to the affected craft/classification/county and report which lines now
// point at a changed rate. Uses the caller's (approver's) RLS-scoped client, so
// it only touches drafts for clients the approver is assigned to. Certified
// payrolls are never recomputed (their computed_json snapshot is frozen).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/database.types';
import {
  revalidateOpenPayrolls,
  type PayrollForRevalidation,
  type RevalidationFlag,
} from '@/lib/regwatch/select';
import type { InForceDetermination } from '@/lib/regwatch/types';

type Client = SupabaseClient<Database>;

function norm(s: string): string {
  return s.trim().toLowerCase();
}

export async function revalidateAfterApproval(
  supabase: Client,
  determinationId: string,
): Promise<RevalidationFlag[]> {
  const { data: det } = await supabase
    .from('determinations')
    .select('craft, classification, county')
    .eq('id', determinationId)
    .maybeSingle();
  if (!det) return [];

  const { data: detRows } = await supabase
    .from('determinations')
    .select('id, craft, classification, county, effective_on, base_rate_cents, fringe_rate_cents, expires_on')
    .eq('county', det.county)
    .eq('classification', det.classification);
  const determinations: InForceDetermination[] = (detRows ?? []).map((d) => ({
    id: d.id,
    craft: d.craft,
    classification: d.classification,
    county: d.county,
    effectiveOn: d.effective_on,
    baseRateCents: d.base_rate_cents,
    fringeRateCents: d.fringe_rate_cents,
    expiresOn: d.expires_on,
  }));

  const { data: draftPayrolls } = await supabase
    .from('payrolls')
    .select('id, payroll_number, week_ending, project_id')
    .eq('status', 'draft');
  const draftIds = (draftPayrolls ?? []).map((p) => p.id);
  if (draftIds.length === 0) return [];

  const projectIds = [...new Set((draftPayrolls ?? []).map((p) => p.project_id))];
  const { data: projects } = await supabase.from('projects').select('id, county').in('id', projectIds);
  const countyByProject = new Map((projects ?? []).map((p) => [p.id, p.county]));

  const { data: lines } = await supabase
    .from('payroll_lines')
    .select('id, payroll_id, classification, determination_id')
    .in('payroll_id', draftIds);
  const lineDetIds = [...new Set((lines ?? []).map((l) => l.determination_id).filter((x): x is string => Boolean(x)))];
  const { data: lineDets } = lineDetIds.length
    ? await supabase.from('determinations').select('id, craft, base_rate_cents, fringe_rate_cents').in('id', lineDetIds)
    : { data: [] as { id: string; craft: string; base_rate_cents: number; fringe_rate_cents: number }[] };
  const lineDetById = new Map((lineDets ?? []).map((d) => [d.id, d]));
  const payrollById = new Map((draftPayrolls ?? []).map((p) => [p.id, p]));

  const grouped = new Map<string, PayrollForRevalidation>();
  for (const l of lines ?? []) {
    if (norm(l.classification) !== norm(det.classification)) continue;
    const payroll = payrollById.get(l.payroll_id);
    if (!payroll) continue;
    const county = countyByProject.get(payroll.project_id) ?? '';
    if (norm(county) !== norm(det.county)) continue;
    const ld = l.determination_id ? lineDetById.get(l.determination_id) : undefined;
    let group = grouped.get(payroll.id);
    if (!group) {
      group = {
        payrollId: payroll.id,
        payrollNumber: payroll.payroll_number,
        weekEnding: payroll.week_ending,
        status: 'draft',
        lines: [],
      };
      grouped.set(payroll.id, group);
    }
    group.lines.push({
      lineId: l.id,
      craft: ld?.craft ?? det.craft,
      classification: l.classification,
      county,
      currentDeterminationId: l.determination_id,
      currentBaseRateCents: ld?.base_rate_cents ?? 0,
      currentFringeRateCents: ld?.fringe_rate_cents ?? 0,
    });
  }

  return revalidateOpenPayrolls([...grouped.values()], determinations);
}
