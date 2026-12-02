// Determination selection and re-validation of OPEN payrolls after a rate change.
// Certified payrolls are never recomputed here (they are frozen by computed_json
// and the DB triggers); this operates only on drafts, and skips any non-draft
// payroll defensively even if one is passed in.
import type { InForceDetermination } from '@/lib/regwatch/types';

export interface LineForRevalidation {
  lineId: string;
  craft: string;
  classification: string;
  county: string;
  currentDeterminationId: string | null;
  currentBaseRateCents: number;
  currentFringeRateCents: number;
}

export interface PayrollForRevalidation {
  payrollId: string;
  payrollNumber: number;
  weekEnding: string;
  status?: string;
  lines: LineForRevalidation[];
}

export interface RevalidationFlag {
  payrollId: string;
  payrollNumber: number;
  lineId: string;
  classification: string;
  reason: 'rate_changed' | 'newer_version';
  fromDeterminationId: string | null;
  toDeterminationId: string;
  fromBaseRateCents: number;
  toBaseRateCents: number;
  fromFringeRateCents: number;
  toFringeRateCents: number;
}

function norm(s: string): string {
  return s.trim().toLowerCase();
}

function sameClassification(
  a: { craft: string; classification: string; county: string },
  b: { craft: string; classification: string; county: string },
): boolean {
  return (
    norm(a.craft) === norm(b.craft) &&
    norm(a.classification) === norm(b.classification) &&
    norm(a.county) === norm(b.county)
  );
}

// The in-force determination for a (craft, classification, county) as of a week:
// the newest row whose effective date is on or before the week ending. Future
// dated and non-matching rows are ignored.
export function selectDeterminationForLine(
  key: { craft: string; classification: string; county: string },
  determinations: InForceDetermination[],
  weekEnding: string,
): InForceDetermination | null {
  let best: InForceDetermination | null = null;
  for (const d of determinations) {
    if (!sameClassification(d, key)) continue;
    if (d.effectiveOn > weekEnding) continue;
    if (best === null || d.effectiveOn > best.effectiveOn) best = d;
  }
  return best;
}

export function revalidateOpenPayrolls(
  payrolls: PayrollForRevalidation[],
  determinations: InForceDetermination[],
): RevalidationFlag[] {
  const flags: RevalidationFlag[] = [];
  for (const p of payrolls) {
    if (p.status && p.status !== 'draft') continue; // never touch certified/filed
    for (const line of p.lines) {
      const best = selectDeterminationForLine(line, determinations, p.weekEnding);
      if (!best) continue;
      const rateChanged =
        best.baseRateCents !== line.currentBaseRateCents ||
        best.fringeRateCents !== line.currentFringeRateCents;
      const idChanged = best.id !== line.currentDeterminationId;
      if (rateChanged || idChanged) {
        flags.push({
          payrollId: p.payrollId,
          payrollNumber: p.payrollNumber,
          lineId: line.lineId,
          classification: line.classification,
          reason: rateChanged ? 'rate_changed' : 'newer_version',
          fromDeterminationId: line.currentDeterminationId,
          toDeterminationId: best.id,
          fromBaseRateCents: line.currentBaseRateCents,
          toBaseRateCents: best.baseRateCents,
          fromFringeRateCents: line.currentFringeRateCents,
          toFringeRateCents: best.fringeRateCents,
        });
      }
    }
  }
  return flags;
}
