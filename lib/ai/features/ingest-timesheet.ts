// Feature 6.1: ingest a timesheet into the week's schema. The built-in, keyless
// default handles STRUCTURED files (CSV/TSV) with a real RFC4180 parser plus a
// per-contractor column-mapping template or header-keyword auto-detection; hours
// land in the engine's canonical Monday..Sunday order and pay is NEVER computed
// here (the engine computes money only after a human imports confirmed rows).
// PDF/image timesheets are pixels a CSV parser cannot read: those route through
// the gateway's vision_extract task to a self-hosted model when one is
// configured, and otherwise return no rows with a manual-entry message (never a
// paid call, never fabricated hours). normalizeExtractedRows re-checks any model
// output through the same deterministic rules.
import Decimal from 'decimal.js';
import { classifyText } from './classify';
import { formatHours } from '@/lib/money';

export const INGEST_VERSION = '1.0.0';

export interface TimesheetTemplate {
  delimiter?: string;
  headerRow?: boolean; // default true
  nameCol: string | number;
  classificationCol?: string | number;
  dayCols: (string | number)[]; // seven entries, Monday..Sunday
}

export interface IngestInput {
  text: string;
  delimiter?: string;
  template?: TimesheetTemplate;
}

export interface IngestRow {
  name: string;
  classification: string | null;
  hours_by_day: number[]; // length 7, Monday..Sunday
  confidence: number;
  _issues?: string[];
}

export interface IngestResult {
  rows: IngestRow[];
  meta: { parsedBy: 'template' | 'autodetect'; needsReview: boolean; lowConfidenceCount: number };
}

// RFC4180 delimited parse: honors quoted fields, embedded delimiters, escaped
// quotes (""), and CRLF or LF line endings.
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  const s = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop blank lines (a row whose every cell is empty).
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function sniffDelimiter(text: string): string {
  const firstLine = text.replace(/\r\n/g, '\n').split('\n')[0] ?? '';
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  return tabs > commas ? '\t' : ',';
}

function resolveCol(spec: string | number, header: string[]): number {
  if (typeof spec === 'number') return spec;
  const n = spec.trim().toLowerCase();
  return header.findIndex((h) => {
    const hl = h.trim().toLowerCase();
    return hl === n || hl.includes(n);
  });
}

function dayIndexForHeader(h: string): number {
  const s = h.trim().toLowerCase();
  const map: [RegExp, number][] = [
    [/^mon/, 0],
    [/^tue/, 1],
    [/^wed/, 2],
    [/^thu/, 3],
    [/^fri/, 4],
    [/^sat/, 5],
    [/^sun/, 6],
  ];
  for (const [re, i] of map) if (re.test(s)) return i;
  return -1;
}

function autoDayCols(header: string[]): number[] {
  const cols = new Array(7).fill(-1);
  header.forEach((h, idx) => {
    const d = dayIndexForHeader(h);
    if (d >= 0 && cols[d] === -1) cols[d] = idx;
  });
  return cols;
}

// Normalize a raw classification cell: a value whose keywords match a known trade
// (e.g. "framer" -> Carpenter) is canonicalized; any other non-empty label is
// kept as the contractor wrote it; empty is null and flagged.
function normalizeClassification(raw: string): { classification: string | null; issue?: string } {
  const t = (raw ?? '').trim();
  if (!t) return { classification: null, issue: 'missing classification' };
  const r = classifyText(t);
  if (r.confidence >= 0.9 && r.classification) return { classification: r.classification };
  return { classification: t };
}

function parseHours(cell: string): { hours: number; issue?: string } {
  const t = (cell ?? '').trim();
  if (t === '') return { hours: 0 };
  const negative = /^-/.test(t);
  const cleaned = t.replace(/[^0-9.]/g, '');
  // Reject empty, a bare dot, or a multi-dot token (e.g. "1.2.3") before
  // constructing a Decimal, which would otherwise throw and 500 the ingest.
  if (cleaned === '' || cleaned === '.' || (cleaned.match(/\./g) ?? []).length > 1) {
    return { hours: 0, issue: `non-numeric hours "${t}"` };
  }
  let n: number;
  try {
    n = new Decimal(cleaned).toNumber();
  } catch {
    return { hours: 0, issue: `non-numeric hours "${t}"` };
  }
  if (negative) return { hours: 0, issue: 'negative hours clamped to 0' };
  if (n > 24) return { hours: 24, issue: `hours ${formatHours(n)} clamped to 24` };
  return { hours: n };
}

function buildRow(
  cells: string[],
  nameIdx: number,
  classIdx: number,
  dayCols: number[],
  parsedBy: 'template' | 'autodetect',
): IngestRow {
  const issues: string[] = [];
  let confidence = 1;
  if (parsedBy === 'autodetect') confidence -= 0.1;

  const rawName = (cells[nameIdx] ?? '').trim();
  const name = rawName || 'Unknown worker';
  if (!rawName) {
    issues.push('missing worker name');
    confidence -= 0.3;
  }

  const rawClass = classIdx >= 0 ? (cells[classIdx] ?? '') : '';
  const { classification, issue: classIssue } = normalizeClassification(rawClass);
  if (classIssue) {
    issues.push(classIssue);
    confidence -= 0.3;
  }

  const hours_by_day = dayCols.map((ci) => {
    const { hours, issue } = parseHours(cells[ci] ?? '');
    if (issue) {
      issues.push(issue);
      confidence -= 0.2;
    }
    return hours;
  });

  confidence = Math.max(0, Math.min(1, confidence));
  const row: IngestRow = { name, classification, hours_by_day, confidence };
  if (issues.length) row._issues = issues;
  return row;
}

export function ingestTimesheet(input: IngestInput): IngestResult {
  const parsedBy: 'template' | 'autodetect' = input.template ? 'template' : 'autodetect';
  const text = input.text ?? '';
  const delimiter = input.delimiter ?? input.template?.delimiter ?? sniffDelimiter(text);
  const grid = parseDelimited(text, delimiter);
  if (grid.length === 0) {
    return { rows: [], meta: { parsedBy, needsReview: true, lowConfidenceCount: 0 } };
  }

  const headerRowPresent = input.template?.headerRow ?? true;
  const header = headerRowPresent ? grid[0] : [];
  const dataRows = headerRowPresent ? grid.slice(1) : grid;

  let nameIdx: number;
  let classIdx: number;
  let dayCols: number[];
  if (input.template) {
    nameIdx = resolveCol(input.template.nameCol, header);
    classIdx =
      input.template.classificationCol != null ? resolveCol(input.template.classificationCol, header) : -1;
    dayCols = input.template.dayCols.map((c) => resolveCol(c, header));
  } else {
    nameIdx = header.findIndex((h) => /name|employee|worker/i.test(h));
    classIdx = header.findIndex((h) => /class|craft|trade/i.test(h));
    dayCols = autoDayCols(header);
  }

  const mappingComplete = nameIdx >= 0 && dayCols.length === 7 && dayCols.every((c) => c >= 0);
  if (!mappingComplete) {
    // Could not map the required columns; do not guess. Route to manual mapping.
    return { rows: [], meta: { parsedBy, needsReview: true, lowConfidenceCount: 0 } };
  }

  const rows = dataRows.map((cells) => buildRow(cells, nameIdx, classIdx, dayCols, parsedBy));
  const lowConfidenceCount = rows.filter((r) => r.confidence < 0.8).length;
  const needsReview = rows.some((r) => r.confidence < 0.8 || (r._issues?.length ?? 0) > 0);
  return { rows, meta: { parsedBy, needsReview, lowConfidenceCount } };
}

// Re-validate rows that came from a model (vision_extract on a PDF/image) through
// the same deterministic rules: clamp hours to [0,24] in seven-day order and
// normalize the classification. The model is never trusted to produce final
// values.
export function normalizeExtractedRows(
  rows: { name?: unknown; classification?: unknown; hours_by_day?: unknown; confidence?: unknown }[],
): IngestRow[] {
  return rows.map((r) => {
    const issues: string[] = [];
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : 'Unknown worker';
    if (name === 'Unknown worker') issues.push('missing worker name');
    const rawClass = typeof r.classification === 'string' ? r.classification : '';
    const { classification, issue } = normalizeClassification(rawClass);
    if (issue) issues.push(issue);
    const src = Array.isArray(r.hours_by_day) ? (r.hours_by_day as unknown[]) : [];
    const hours_by_day: number[] = [];
    for (let i = 0; i < 7; i++) {
      const v = Number(src[i] ?? 0);
      if (!Number.isFinite(v) || v < 0) {
        hours_by_day.push(0);
        issues.push(`day ${i + 1} not a valid number`);
      } else if (v > 24) {
        hours_by_day.push(24);
        issues.push(`day ${i + 1} clamped to 24`);
      } else {
        hours_by_day.push(v);
      }
    }
    const confidence = Math.max(0, Math.min(1, typeof r.confidence === 'number' ? r.confidence : 0.5));
    const row: IngestRow = { name, classification, hours_by_day, confidence };
    if (issues.length) row._issues = issues;
    return row;
  });
}
