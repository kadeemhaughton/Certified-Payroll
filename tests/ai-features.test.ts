import { describe, it, expect } from 'vitest';
import { explainFlags } from '@/lib/ai/features/explain-validation';
import { classifyText, resolveDetermination, isKnownClassification, CRAFT_LABELS } from '@/lib/ai/features/classify';
import { ingestTimesheet } from '@/lib/ai/features/ingest-timesheet';
import { parseDeterminationFeature } from '@/lib/ai/features/parse-determination';
import { assembleAuditResponse } from '@/lib/ai/features/draft-audit-response';
import { validateAgainstSchema } from '@/lib/ai/validate';
import { visionExtractSchema, explainSchema } from '@/lib/ai/schemas';
import { computePayroll, validatePayroll, type ValidationFlag } from '@/lib/engine';
import type { InForceDetermination } from '@/lib/regwatch/types';

// ---------------------------------------------------------------------------
// F4 explain-validation
// ---------------------------------------------------------------------------
describe('explainFlags', () => {
  it('returns one entry per flag, in order, keyed on the flag code', () => {
    const flags: ValidationFlag[] = [
      { code: 'daily_overtime', level: 'ok', message: 'a' },
      { code: 'weekend_premium', level: 'warn', message: 'b' },
    ];
    const out = explainFlags({ flags });
    expect(out.map((e) => e.flag)).toEqual(['daily_overtime', 'weekend_premium']);
    expect(out[0].explanation).toBe('a');
  });

  it('has a template for all five engine codes with a non-empty fix', () => {
    const codes = ['daily_overtime', 'underpayment_guard', 'fringe_all_hours', 'apprentice_ratio', 'weekend_premium'];
    const flags: ValidationFlag[] = codes.map((code) => ({ code, level: 'warn', message: code }));
    const out = explainFlags({ flags });
    for (const e of out) expect(e.suggested_fix.length).toBeGreaterThan(0);
  });

  it('names the apprentice-hours gap computed from the engine, not invented', () => {
    // 40 journeyman hours, 0 apprentice -> minimum 8, gap 8.
    const inputs = [
      { workerName: 'J', classification: 'Laborer', base: 38, fringe: 24.5, days: [8, 8, 8, 8, 8, 0, 0], apprentice: false },
    ];
    const computed = computePayroll(inputs);
    const flags: ValidationFlag[] = [{ code: 'apprentice_ratio', level: 'warn', message: 'ratio low' }];
    const out = explainFlags({ flags, computed });
    expect(out[0].suggested_fix).toContain('8');
    expect(out[0].suggested_fix).toContain('DAS-142');
  });

  it('gives ok-level flags a no-action fix and never throws on an unknown code', () => {
    const out = explainFlags({
      flags: [
        { code: 'daily_overtime', level: 'ok', message: 'ok' },
        { code: 'some_future_code', level: 'warn', message: 'echo me' },
      ],
    });
    expect(out[0].suggested_fix.toLowerCase()).toContain('no action');
    expect(out[1].explanation).toBe('echo me');
  });

  it('output validates against the explain schema', () => {
    const flags = validatePayroll([
      { workerName: 'A', classification: 'Carpenter', base: 45, fringe: 30, days: [8, 8, 10, 8, 8, 2, 0], apprentice: false },
    ]);
    const out = explainFlags({ flags });
    expect(validateAgainstSchema(out, explainSchema).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// F2 classify
// ---------------------------------------------------------------------------
describe('classifyText (ported TASK_MAP)', () => {
  it('maps a wiring description to electrician at high confidence', () => {
    const r = classifyText('ran conduit and wired a panel');
    expect(r.craftKey).toBe('electrician');
    expect(r.classification).toBe(CRAFT_LABELS.electrician);
    expect(r.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it('maps framing to carpenter', () => {
    expect(classifyText('framing the joists').craftKey).toBe('carpenter');
  });

  it('falls back to laborer at low confidence when no keyword matches', () => {
    const r = classifyText('qwerty zxcvb');
    expect(r.craftKey).toBe('laborer');
    expect(r.confidence).toBeLessThan(0.5);
    expect(r.classification).toBe(CRAFT_LABELS.laborer);
  });

  it('returns no suggestion for empty text', () => {
    const r = classifyText('   ');
    expect(r.classification).toBeNull();
    expect(r.confidence).toBe(0);
  });
});

describe('resolveDetermination', () => {
  const dets: InForceDetermination[] = [
    { id: 'd1', craft: 'electrician', classification: 'Inside Wireman (Electrician)', county: 'Alameda', effectiveOn: '2026-02-01', baseRateCents: 5200, fringeRateCents: 2800 },
    { id: 'd2', craft: 'electrician', classification: 'Inside Wireman (Electrician)', county: 'Alameda', effectiveOn: '2026-08-01', baseRateCents: 5350, fringeRateCents: 2800 },
    { id: 'd3', craft: 'carpenter', classification: 'Carpenter (Journeyman)', county: 'Sacramento', effectiveOn: '2026-01-01', baseRateCents: 4500, fringeRateCents: 3000 },
  ];

  it('picks the newest determination effective on or before the date', () => {
    const r = classifyText('wiring');
    expect(resolveDetermination(r, dets, 'Alameda', '2026-09-01')?.id).toBe('d2');
    expect(resolveDetermination(r, dets, 'Alameda', '2026-03-01')?.id).toBe('d1');
  });

  it('returns null when no determination exists for the county (flagged, not guessed)', () => {
    const r = classifyText('wiring');
    expect(resolveDetermination(r, dets, 'Fresno', '2026-09-01')).toBeNull();
  });

  it('knows a real classification from an invented one', () => {
    expect(isKnownClassification('Inside Wireman (Electrician)', dets)).toBe(true);
    expect(isKnownClassification('Imaginary Trade', [])).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// F1 ingest-timesheet
// ---------------------------------------------------------------------------
describe('ingestTimesheet', () => {
  it('parses a comma CSV with a quoted comma in the name, days in Mon..Sun order', () => {
    const csv = 'Name,Classification,Mon,Tue,Wed,Thu,Fri,Sat,Sun\n"Okafor, J.",Laborer,8,8,9,8,8,0,0\n';
    const out = ingestTimesheet({ text: csv });
    expect(out.meta.parsedBy).toBe('autodetect');
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0].name).toBe('Okafor, J.');
    expect(out.rows[0].hours_by_day).toEqual([8, 8, 9, 8, 8, 0, 0]);
  });

  it('auto-detects a tab-delimited file', () => {
    const tsv = 'Name\tClassification\tMon\tTue\tWed\tThu\tFri\tSat\tSun\nJ. Rhodes\tLaborer\t8\t8\t8\t8\t8\t0\t0\n';
    const out = ingestTimesheet({ text: tsv });
    expect(out.rows[0].name).toBe('J. Rhodes');
    expect(out.rows[0].hours_by_day).toEqual([8, 8, 8, 8, 8, 0, 0]);
  });

  it('maps reordered columns through a template', () => {
    const csv = 'emp,trade,su,sa,fr,th,we,tu,mo\nA. Worker,Carpenter,0,0,8,8,8,8,8\n';
    const out = ingestTimesheet({
      text: csv,
      template: { nameCol: 'emp', classificationCol: 'trade', dayCols: ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] },
    });
    expect(out.meta.parsedBy).toBe('template');
    expect(out.rows[0].hours_by_day).toEqual([8, 8, 8, 8, 8, 0, 0]);
  });

  it('normalizes a free-text trade (framer -> Carpenter)', () => {
    const csv = 'Name,Classification,Mon,Tue,Wed,Thu,Fri,Sat,Sun\nA,framer,8,8,8,8,8,0,0\n';
    const out = ingestTimesheet({ text: csv });
    expect(out.rows[0].classification).toBe(CRAFT_LABELS.carpenter);
  });

  it('flags a non-numeric cell: zeroes it, records an issue, lowers confidence, needsReview', () => {
    const csv = 'Name,Classification,Mon,Tue,Wed,Thu,Fri,Sat,Sun\nA,Laborer,8,off,8,8,8,0,0\n';
    const out = ingestTimesheet({ text: csv });
    expect(out.rows[0].hours_by_day[1]).toBe(0);
    expect(out.rows[0]._issues?.length).toBeGreaterThan(0);
    expect(out.rows[0].confidence).toBeLessThan(0.8);
    expect(out.meta.needsReview).toBe(true);
  });

  it('clamps an out-of-range day to 24 with an issue', () => {
    const csv = 'Name,Classification,Mon,Tue,Wed,Thu,Fri,Sat,Sun\nA,Laborer,25,8,8,8,8,0,0\n';
    const out = ingestTimesheet({ text: csv });
    expect(out.rows[0].hours_by_day[0]).toBe(24);
    expect(out.rows[0]._issues?.some((i) => i.includes('24'))).toBe(true);
  });

  it('does not throw on a malformed numeric cell; zeroes and flags it', () => {
    const csv = 'Name,Classification,Mon,Tue,Wed,Thu,Fri,Sat,Sun\nA,Laborer,1.2.3,8,8,8,8,0,0\n';
    const out = ingestTimesheet({ text: csv });
    expect(out.rows[0].hours_by_day[0]).toBe(0);
    expect(out.rows[0]._issues?.some((i) => i.includes('non-numeric'))).toBe(true);
  });

  it('marks a missing classification null and flagged, never guessed', () => {
    const csv = 'Name,Classification,Mon,Tue,Wed,Thu,Fri,Sat,Sun\nA,,8,8,8,8,8,0,0\n';
    const out = ingestTimesheet({ text: csv });
    expect(out.rows[0].classification).toBeNull();
    expect(out.rows[0]._issues?.some((i) => i.includes('classification'))).toBe(true);
  });

  it('returns no rows and needsReview when the columns cannot be mapped', () => {
    const csv = 'Name,Mon,Tue,Thu,Fri,Sat,Sun\nA,8,8,8,8,0,0\n'; // no Wed column
    const out = ingestTimesheet({ text: csv });
    expect(out.rows).toHaveLength(0);
    expect(out.meta.needsReview).toBe(true);
  });

  it('output always matches the vision_extract schema and carries no pay fields', () => {
    const csv = 'Name,Classification,Mon,Tue,Wed,Thu,Fri,Sat,Sun\nA,Laborer,8,8,8,8,8,0,0\n';
    const out = ingestTimesheet({ text: csv });
    expect(validateAgainstSchema({ rows: out.rows }, visionExtractSchema).ok).toBe(true);
    expect('gross' in out.rows[0]).toBe(false);
    expect('grossCents' in out.rows[0]).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// F3 parse-determination
// ---------------------------------------------------------------------------
describe('parseDeterminationFeature', () => {
  const dirCtx = { county: 'Alameda', cycleId: 'c1', effectiveOn: '2026-08-22', sourceUrl: 'https://dir' };

  it('parses a DIR county table to base/fringe cents, fringe summed once', () => {
    const html =
      '<table>' +
      '<tr><th>Classification</th><th>Basic Hourly Rate</th><th>Health &amp; Welfare</th><th>Pension</th><th>Expiration</th></tr>' +
      '<tr><td>Inside Wireman</td><td>$52.00</td><td>$18.00</td><td>$10.00</td><td>2027-02-28</td></tr>' +
      '</table>';
    const r = parseDeterminationFeature({ provider: 'dir', text: html, ctx: dirCtx });
    expect(r.parseShapeOk).toBe(true);
    expect(r.base).toBe(5200);
    expect(r.fringe).toBe(2800);
    expect(r.confidence).toBe(1);
  });

  it('parses a SAM DBRA determination', () => {
    const txt = '   RATES    FRINGES\nLABORER: Common or General.......$ 30.00  15.50\n';
    const r = parseDeterminationFeature({
      provider: 'sam',
      text: txt,
      ctx: { county: 'Alameda', wdNumber: 'CA20260001', wdRevision: '0', effectiveOn: '2026-01-01', sourceUrl: 'https://sam' },
    });
    expect(r.parseShapeOk).toBe(true);
    expect(r.base).toBe(3000);
    expect(r.fringe).toBe(1550);
  });

  it('raises a parse-shape alert (no rate) on layout drift', () => {
    const r = parseDeterminationFeature({ provider: 'dir', text: '<table><tr><td>garbage</td></tr></table>', ctx: dirCtx });
    expect(r.parseShapeOk).toBe(false);
    expect(r.base).toBeNull();
    expect(r.confidence).toBe(0);
    expect(r.rows).toHaveLength(0);
  });

  it('diffs against the in-force row', () => {
    const html =
      '<table>' +
      '<tr><th>Classification</th><th>Basic Hourly Rate</th><th>Health &amp; Welfare</th><th>Expiration</th></tr>' +
      '<tr><td>Inside Wireman</td><td>$53.50</td><td>$28.00</td><td>2027-02-28</td></tr>' +
      '</table>';
    const inForce: InForceDetermination = {
      id: 'd1', craft: 'Inside Wireman', classification: 'Inside Wireman', county: 'Alameda', effectiveOn: '2026-02-01', baseRateCents: 5200, fringeRateCents: 2800,
    };
    const r = parseDeterminationFeature({ provider: 'dir', text: html, ctx: dirCtx, inForce });
    expect(r.base).toBe(5350);
    expect(r.diff.baseRateCents).toEqual({ from: 5200, to: 5350 });
  });
});

// ---------------------------------------------------------------------------
// F5 draft-audit-response
// ---------------------------------------------------------------------------
describe('assembleAuditResponse', () => {
  const request = {
    fromParty: 'DIR Compliance',
    requestText: 'Provide CPRs',
    receivedOn: '2026-11-20',
    status: 'open' as const,
    projectName: 'Cedar Creek Elementary',
    awardingBody: 'Cedar Valley USD',
    clientName: 'Harland Builders',
  };
  const payrolls = [
    { payrollId: 'p1', payrollNumber: 1, weekEnding: '2026-11-07', status: 'certified', cprPaths: ['cpr/p1.csv'] },
    { payrollId: 'p2', payrollNumber: 2, weekEnding: '2026-11-14', status: 'draft', cprPaths: [] },
  ];

  it('includes only certified/filed weeks and lists the rest as missing', () => {
    const r = assembleAuditResponse({
      request,
      requestedWeeks: ['2026-11-07', '2026-11-14', '2026-11-21'],
      payrolls,
      asOf: '2026-11-25',
    });
    expect(r.meta.missing).toContain('2026-11-14'); // draft, never attached
    expect(r.meta.missing).toContain('2026-11-21'); // no payroll at all
    expect(r.meta.missing).not.toContain('2026-11-07');
    const cprLabels = r.documentSet.filter((d) => d.kind === 'cpr').map((d) => d.label);
    expect(cprLabels.some((l) => l.includes('2026-11-07'))).toBe(true);
    expect(cprLabels.some((l) => l.includes('2026-11-14'))).toBe(false);
  });

  it('computes the due date as received + 10 calendar days (matching the SQL)', () => {
    const r = assembleAuditResponse({ request, requestedWeeks: ['2026-11-07'], payrolls, asOf: '2026-11-25' });
    expect(r.meta.responseDueOn).toBe('2026-11-30');
    expect(r.meta.clock.level).toBe('on_track');
  });

  it('drafts the verbatim Labor Code 1776 cover sentence', () => {
    const r = assembleAuditResponse({ request, requestedWeeks: ['2026-11-07'], payrolls, asOf: '2026-11-25' });
    expect(r.coverText).toContain(
      'Please find enclosed the certified payroll records responsive to your request for Cedar Creek Elementary.',
    );
    expect(r.coverText).toContain('certified under Labor Code 1776');
    expect(r.documentSet[0].kind).toBe('cover');
  });

  it('encloses every certified payroll for a week, not just one (no collapse by week)', () => {
    const r = assembleAuditResponse({
      request,
      requestedWeeks: ['2026-11-07'],
      payrolls: [
        { payrollId: 'p1', payrollNumber: 1, weekEnding: '2026-11-07', status: 'certified', cprPaths: ['cpr/p1.csv'] },
        { payrollId: 'p9', payrollNumber: 9, weekEnding: '2026-11-07', status: 'filed', cprPaths: ['cpr/p9.csv'] },
      ],
      asOf: '2026-11-25',
    });
    const cprs = r.documentSet.filter((d) => d.kind === 'cpr');
    expect(cprs).toHaveLength(2);
    expect(r.meta.missing).not.toContain('2026-11-07');
  });

  it('encloses an lcp_review payroll (certified, in the filing pipeline), never missing', () => {
    const r = assembleAuditResponse({
      request,
      requestedWeeks: ['2026-11-07'],
      payrolls: [{ payrollId: 'p1', payrollNumber: 1, weekEnding: '2026-11-07', status: 'lcp_review', cprPaths: ['cpr/p1.csv'] }],
      asOf: '2026-11-25',
    });
    expect(r.meta.missing).not.toContain('2026-11-07');
    expect(r.documentSet.some((d) => d.kind === 'cpr')).toBe(true);
  });

  it('reports a closed request clock as closed', () => {
    const r = assembleAuditResponse({
      request: { ...request, status: 'closed' },
      requestedWeeks: ['2026-11-07'],
      payrolls,
      asOf: '2026-12-25',
    });
    expect(r.meta.clock.level).toBe('closed');
  });
});
