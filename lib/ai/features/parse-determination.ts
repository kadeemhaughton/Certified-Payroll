// Feature 6.3: parse a wage determination and diff it against the in-force row.
// This REUSES the Phase 2 parsers verbatim (parseDirCountyTable for DIR county
// HTML, parseSamWd for SAM.gov DBRA text) and the pure diffDetermination. Both
// parsers are version-tolerant: on layout drift they return parseShapeOk=false
// with zero rows, so this feature raises the existing human-visible parse-shape
// alert instead of emitting a wrong rate. It NEVER writes a determinations row;
// it only proposes a candidate + diff for the regulatory-watch review queue,
// where an onshore_approver approves it (the only path a rate enters the engine).
// base/fringe are integer-cent DRAFT display values copied straight from the
// parser, never recomputed.
import { parseDirCountyTable, type DirParseContext } from '@/lib/regwatch/parse-dir';
import { parseSamWd, type SamParseContext } from '@/lib/regwatch/parse-sam';
import { diffDetermination, type DeterminationDiff } from '@/lib/regwatch/diff';
import type { InForceDetermination, RateCandidate } from '@/lib/regwatch/types';

export const PARSE_DET_VERSION = '1.0.0';

export interface ParseDetInput {
  provider: 'dir' | 'sam';
  text: string;
  ctx: DirParseContext | SamParseContext;
  inForce?: InForceDetermination | null;
  classification?: string; // which classification to select; default the first row
}

export interface ParsedPredetermined {
  effective_on: string;
  base: number | null;
  fringe: number | null;
}

export interface ParseDetResult {
  provider: 'dir' | 'sam';
  parseShapeOk: boolean;
  craft: string | null;
  county: string | null;
  base: number | null; // integer cents
  fringe: number | null; // integer cents
  ot_rule: unknown | null;
  predetermined: ParsedPredetermined[];
  diff: DeterminationDiff;
  confidence: number;
  rows: RateCandidate[];
}

function norm(s: string): string {
  return s.trim().toLowerCase();
}

export function parseDeterminationFeature(input: ParseDetInput): ParseDetResult {
  const result =
    input.provider === 'sam'
      ? parseSamWd(input.text, input.ctx as SamParseContext)
      : parseDirCountyTable(input.text, input.ctx as DirParseContext);

  const county = (input.ctx as { county?: string }).county ?? null;
  const base: ParseDetResult = {
    provider: input.provider,
    parseShapeOk: result.parseShapeOk,
    craft: null,
    county,
    base: null,
    fringe: null,
    ot_rule: null,
    predetermined: [],
    diff: {},
    confidence: 0,
    rows: result.rows,
  };

  if (!result.parseShapeOk || result.rows.length === 0) return base;

  // Exact normalized classification match (as run.ts does), else the first row.
  const want = input.classification ? norm(input.classification) : null;
  const candidate = want ? result.rows.find((r) => norm(r.classification) === want) : result.rows[0];
  if (!candidate) return { ...base, parseShapeOk: true };

  const predetermined: ParsedPredetermined[] = (candidate.predeterminedIncreases ?? []).map((p) => ({
    effective_on: p.effectiveOn,
    base: p.baseRateCents ?? null,
    fringe: p.fringeRateCents ?? null,
  }));

  return {
    provider: input.provider,
    parseShapeOk: true,
    craft: candidate.craft,
    county: candidate.county,
    base: candidate.baseRateCents,
    fringe: candidate.fringeRateCents,
    ot_rule: candidate.otRuleJson ?? null,
    predetermined,
    diff: diffDetermination(input.inForce ?? null, candidate),
    confidence: 1,
    rows: result.rows,
  };
}
