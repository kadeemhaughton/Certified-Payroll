// Structured field diff between the in-force determination and a freshly fetched
// candidate. Returns an empty object when nothing substantive changed. Only the
// fields that drive pay or scheduling are compared.
import type { InForceDetermination, RateCandidate } from '@/lib/regwatch/types';

export interface FieldChange {
  from: unknown;
  to: unknown;
}

export type DeterminationDiff = Partial<
  Record<
    'baseRateCents' | 'fringeRateCents' | 'effectiveOn' | 'expiresOn' | 'otRule' | 'predeterminedIncreases',
    FieldChange
  >
>;

function jsonEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function diffDetermination(
  inForce: InForceDetermination | null,
  candidate: RateCandidate,
): DeterminationDiff {
  const diff: DeterminationDiff = {};
  if (!inForce) {
    // A brand-new classification (nothing in force) is itself the change.
    diff.baseRateCents = { from: null, to: candidate.baseRateCents };
    diff.fringeRateCents = { from: null, to: candidate.fringeRateCents };
    diff.effectiveOn = { from: null, to: candidate.effectiveOn };
    return diff;
  }
  if (inForce.baseRateCents !== candidate.baseRateCents) {
    diff.baseRateCents = { from: inForce.baseRateCents, to: candidate.baseRateCents };
  }
  if (inForce.fringeRateCents !== candidate.fringeRateCents) {
    diff.fringeRateCents = { from: inForce.fringeRateCents, to: candidate.fringeRateCents };
  }
  if (inForce.effectiveOn !== candidate.effectiveOn) {
    diff.effectiveOn = { from: inForce.effectiveOn, to: candidate.effectiveOn };
  }
  if ((inForce.expiresOn ?? null) !== (candidate.expiresOn ?? null)) {
    diff.expiresOn = { from: inForce.expiresOn ?? null, to: candidate.expiresOn ?? null };
  }
  if (!jsonEqual(inForce.otRuleJson, candidate.otRuleJson)) {
    diff.otRule = { from: inForce.otRuleJson ?? null, to: candidate.otRuleJson ?? null };
  }
  if (!jsonEqual(inForce.predeterminedIncreases, candidate.predeterminedIncreases)) {
    diff.predeterminedIncreases = {
      from: inForce.predeterminedIncreases ?? null,
      to: candidate.predeterminedIncreases ?? null,
    };
  }
  return diff;
}

export function hasChange(diff: DeterminationDiff): boolean {
  return Object.keys(diff).length > 0;
}
