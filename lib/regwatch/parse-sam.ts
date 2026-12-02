// Deterministic parser for a federal Davis-Bacon (DBRA) wage determination .txt
// from SAM.gov. SAM.gov has no public wage-determination API and warns that the
// WD text format "recently changed", so this parser is version-tolerant: it
// requires the canonical "RATES  FRINGES" column header and parses dotted-leader
// classification lines. On layout drift it returns parseShapeOk=false with zero
// rows, which surfaces as a human-visible parse-shape alert rather than emitting
// wrong rates. No federal rate enters the engine except from a SAM.gov WD or a
// test fixture. The contract names the governing WD number + revision, so the
// fetcher pulls by identity; this parser extracts the classification rates.
import Decimal from 'decimal.js';
import type { RateCandidate } from '@/lib/regwatch/types';

function toCents(value: string): number {
  const cleaned = value.replace(/[^0-9.]/g, '');
  if (cleaned === '' || cleaned === '.') return 0;
  return new Decimal(cleaned).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export interface SamParseContext {
  county: string;
  wdNumber: string;
  wdRevision: string;
  effectiveOn: string;
  sourceUrl: string;
}

export interface SamParseResult {
  parseShapeOk: boolean;
  rows: RateCandidate[];
}

// A classification line looks like:  "LABORER: Common or General....$ 30.00  15.50"
// (name, dotted leader, base rate, fringe). The RATES/FRINGES header must be
// present for the shape to be trusted.
const RATE_LINE = /^(.*?)\.{2,}\s*\$?\s*([0-9]+(?:\.[0-9]+)?)\s+\$?\s*([0-9]+(?:\.[0-9]+)?)\s*$/;

export function parseSamWd(text: string, ctx: SamParseContext): SamParseResult {
  if (!/RATES\s+FRINGES/i.test(text)) {
    return { parseShapeOk: false, rows: [] };
  }
  const rows: RateCandidate[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const m = line.match(RATE_LINE);
    if (!m) continue;
    const classification = m[1].trim().replace(/\s+/g, ' ');
    if (!classification) continue;
    const baseRateCents = toCents(m[2]);
    const fringeRateCents = toCents(m[3]);
    if (baseRateCents <= 0) continue;
    rows.push({
      provider: 'sam',
      craft: classification,
      classification,
      county: ctx.county,
      wdNumber: ctx.wdNumber,
      wdRevision: ctx.wdRevision,
      effectiveOn: ctx.effectiveOn,
      expiresOn: null, // DBRA general determinations carry no expiration
      baseRateCents,
      fringeRateCents,
      sourceUrl: ctx.sourceUrl,
    });
  }
  return { parseShapeOk: rows.length > 0, rows };
}
