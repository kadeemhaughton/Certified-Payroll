// Deterministic parser for a DIR OPRL county subtrade determination table.
// Recent-cycle county pages are structured HTML tables; this maps the columns by
// header keyword (robust to column reordering) and sums the fringe components
// into a single fringe figure, all in integer cents via decimal.js. It is
// version-tolerant: if the header does not carry the expected columns it returns
// parseShapeOk=false with zero rows (raising a human-visible alert) rather than
// emitting wrong rates. The live DIR HTML will need the keyword map tuned to the
// exact headings; the drift alert is the safety net. Older cycles are PDF/Excel
// and are captured raw for Phase 3 parsing.
import Decimal from 'decimal.js';
import type { RateCandidate } from '@/lib/regwatch/types';

export function parseDirCurrencyToCents(value: string): number {
  const cleaned = String(value).replace(/[^0-9.]/g, '');
  if (cleaned === '' || cleaned === '.') return 0;
  return new Decimal(cleaned).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function rowCells(rowHtml: string): string[] {
  const cells: string[] = [];
  const re = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rowHtml)) !== null) cells.push(stripTags(m[1]));
  return cells;
}

interface ColumnMap {
  classification: number;
  base: number;
  fringeCols: number[];
  expiration: number;
}

function mapColumns(header: string[]): ColumnMap | null {
  const idx = (pred: (h: string) => boolean) => header.findIndex((h) => pred(h.toLowerCase()));
  const classification = idx((h) => h.includes('classification') || h.includes('craft'));
  const base = idx((h) => h.includes('basic') && h.includes('hourly'));
  // De-duplicate: a single combined header (e.g. "Health, Welfare & Pension")
  // can satisfy more than one keyword predicate and resolve to the same column
  // index; summing it once avoids double-counting the fringe.
  const fringeCols = [
    ...new Set(
      [
        idx((h) => h.includes('health') || h.includes('welfare') || h === 'h&w'),
        idx((h) => h.includes('pension')),
        idx((h) => h.includes('vacation')),
        idx((h) => h.includes('training')),
        idx((h) => h.includes('other')),
      ].filter((i) => i >= 0),
    ),
  ];
  const expiration = idx((h) => h.includes('expiration'));
  if (classification < 0 || base < 0 || fringeCols.length === 0) return null;
  return { classification, base, fringeCols, expiration };
}

export interface DirParseResult {
  parseShapeOk: boolean;
  rows: RateCandidate[];
}

export interface DirParseContext {
  county: string;
  cycleId: string;
  effectiveOn: string;
  sourceUrl: string;
}

export function parseDirCountyTable(html: string, ctx: DirParseContext): DirParseResult {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => rowCells(m[1]));
  const headerRow = rows.find((cells) => cells.some((c) => c.toLowerCase().includes('classification')));
  if (!headerRow) return { parseShapeOk: false, rows: [] };
  const cols = mapColumns(headerRow);
  if (!cols) return { parseShapeOk: false, rows: [] };

  const headerIndex = rows.indexOf(headerRow);
  const candidates: RateCandidate[] = [];
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const cells = rows[i];
    if (cells.length < headerRow.length) continue; // skip stray/section rows
    const classification = cells[cols.classification];
    if (!classification) continue;
    const baseRateCents = parseDirCurrencyToCents(cells[cols.base]);
    if (baseRateCents <= 0) continue;
    const fringeRateCents = cols.fringeCols.reduce((sum, c) => sum + parseDirCurrencyToCents(cells[c] ?? ''), 0);
    const expiresOn = cols.expiration >= 0 ? isoOrNull(cells[cols.expiration]) : null;
    candidates.push({
      provider: 'dir',
      craft: classification,
      classification,
      county: ctx.county,
      cycleId: ctx.cycleId,
      effectiveOn: ctx.effectiveOn,
      expiresOn,
      baseRateCents,
      fringeRateCents,
      sourceUrl: ctx.sourceUrl,
    });
  }
  return { parseShapeOk: candidates.length > 0, rows: candidates };
}

function isoOrNull(text: string): string | null {
  const m = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : null;
}
