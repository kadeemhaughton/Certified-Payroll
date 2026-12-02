// Feature 6.2: suggest a prevailing-wage classification from a free-text work
// description. FULLY DETERMINISTIC by default: the TASK_MAP keyword table and the
// first-match/laborer-fallback logic are ported verbatim from the prototype's
// aiClassify (index.html). This is a human-confirmed suggestion aid and never
// produces a wage figure: the rate is resolved from the determinations table by
// resolveDetermination, which uses the same newest-effective-on<=date rule as the
// regulatory-watch selector. A self-hosted model may help only when the keyword
// table has no confident hit, and its suggested classification is forced back
// through resolveDetermination before it is trusted.
import type { InForceDetermination } from '@/lib/regwatch/types';

export const LEXICON_VERSION = '1.0.0';

// Ported verbatim from the prototype TASK_MAP. First match wins.
const TASK_MAP: { re: RegExp; craftKey: string }[] = [
  { re: /wir(e|ing)|conduit|outlet|volt|electric|panel|breaker/i, craftKey: 'electrician' },
  { re: /fram|form(work)?|joist|truss|carpentr|drywall|door|cabinet|stair/i, craftKey: 'carpenter' },
  { re: /concret|cement|mason|slab|pour|trowel|finish/i, craftKey: 'cement' },
  { re: /roof|membrane|shingle|flashing|torch|underlay/i, craftKey: 'roofer' },
  { re: /dig|haul|clean|demo|flag|labor|load|sweep|general/i, craftKey: 'laborer' },
];

// Craft key -> canonical classification label, ported from the prototype RATES.
export const CRAFT_LABELS: Record<string, string> = {
  electrician: 'Inside Wireman (Electrician)',
  carpenter: 'Carpenter (Journeyman)',
  cement: 'Cement Mason',
  roofer: 'Roofer',
  laborer: 'Laborer, Group 1',
};

export interface ClassifyResult {
  craftKey: string;
  classification: string | null;
  confidence: number;
  rationale: string;
}

function norm(s: string): string {
  return s.trim().toLowerCase();
}

// Deterministic classifier. Verbatim behavior from aiClassify: first keyword
// match wins at high confidence; a non-empty description with no match falls back
// to Laborer at low confidence; empty text yields no suggestion (classify
// manually).
export function classifyText(text: string): ClassifyResult {
  const t = (text ?? '').trim();
  if (!t) {
    return {
      craftKey: 'laborer',
      classification: null,
      confidence: 0,
      rationale: 'No work description provided; classify manually.',
    };
  }
  for (const { re, craftKey } of TASK_MAP) {
    if (re.test(t)) {
      return {
        craftKey,
        classification: CRAFT_LABELS[craftKey],
        confidence: 0.9,
        rationale: `Matched keywords for ${CRAFT_LABELS[craftKey]}.`,
      };
    }
  }
  return {
    craftKey: 'laborer',
    classification: CRAFT_LABELS.laborer,
    confidence: 0.2,
    rationale: 'No specific trade keywords matched; defaulted to Laborer, confirm before adding.',
  };
}

// Resolve the determination that the engine would actually apply for a suggested
// classification: the newest row for the county whose effective date is on or
// before the week, matching the classification label or the craft. Returns null
// (flagged, not guessed) when no in-force determination exists.
export function resolveDetermination(
  result: ClassifyResult,
  determinations: InForceDetermination[],
  county: string,
  onDate: string,
): InForceDetermination | null {
  const wantClass = result.classification ? norm(result.classification) : null;
  const wantCraft = norm(result.craftKey);
  let best: InForceDetermination | null = null;
  for (const d of determinations) {
    if (norm(d.county) !== norm(county)) continue;
    if (d.effectiveOn > onDate) continue;
    const matches =
      (wantClass !== null && norm(d.classification) === wantClass) ||
      norm(d.craft) === wantCraft ||
      norm(d.classification).includes(wantCraft);
    if (!matches) continue;
    if (best === null || d.effectiveOn > best.effectiveOn) best = d;
  }
  return best;
}

// True when a model-proposed classification is a real known classification, so a
// model may only pick among labels the system recognizes, never invent one.
export function isKnownClassification(label: string, determinations: InForceDetermination[]): boolean {
  const n = norm(label);
  if (Object.values(CRAFT_LABELS).some((l) => norm(l) === n)) return true;
  return determinations.some((d) => norm(d.classification) === n);
}
