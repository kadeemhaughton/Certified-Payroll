// Shared shapes for the regulatory-watch pipeline. Rates are integer cents, as
// everywhere else in the money layer. These are plain domain objects; the route
// layer maps database rows to and from them.

export interface PredeterminedIncrease {
  effectiveOn: string; // YYYY-MM-DD
  baseRateCents?: number;
  fringeRateCents?: number;
}

export interface RateCandidate {
  provider: 'dir' | 'sam';
  craft: string;
  classification: string;
  county: string;
  detCode?: string | null;
  cycleId?: string | null;
  wdNumber?: string | null;
  wdRevision?: string | null;
  effectiveOn: string;
  expiresOn?: string | null;
  baseRateCents: number;
  fringeRateCents: number;
  otRuleJson?: unknown;
  predeterminedIncreases?: PredeterminedIncrease[];
  sourceUrl?: string | null;
}

// The subset of an in-force determination the selectors and diff need.
export interface InForceDetermination {
  id: string;
  craft: string;
  classification: string;
  county: string;
  effectiveOn: string;
  baseRateCents: number;
  fringeRateCents: number;
  otRuleJson?: unknown;
  predeterminedIncreases?: PredeterminedIncrease[];
  expiresOn?: string | null;
}
