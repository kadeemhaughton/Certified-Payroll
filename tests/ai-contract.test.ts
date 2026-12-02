import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { validateAgainstSchema } from '@/lib/ai/validate';
import {
  classifySchema,
  explainSchema,
  visionExtractSchema,
  parseDeterminationSchema,
  draftSchema,
} from '@/lib/ai/schemas';
import { resolveProvider } from '@/lib/ai/config';
import { classifyText, resolveDetermination } from '@/lib/ai/features/classify';
import { explainFlags } from '@/lib/ai/features/explain-validation';
import { ingestTimesheet } from '@/lib/ai/features/ingest-timesheet';
import { parseDeterminationFeature } from '@/lib/ai/features/parse-determination';
import { assembleAuditResponse } from '@/lib/ai/features/draft-audit-response';
import { validatePayroll } from '@/lib/engine';
import type { InForceDetermination } from '@/lib/regwatch/types';

// Spec section 11: every feature's output validates against its JSON schema for
// the deterministic result, so swapping a provider cannot break the UI contract.
describe('feature output contracts', () => {
  it('classify route-shaped output validates against classifySchema', () => {
    const dets: InForceDetermination[] = [
      { id: 'd1', craft: 'electrician', classification: 'Inside Wireman (Electrician)', county: 'Alameda', effectiveOn: '2026-02-01', baseRateCents: 5200, fringeRateCents: 2800 },
    ];
    const r = classifyText('wiring a panel');
    const det = r.classification ? resolveDetermination(r, dets, 'Alameda', '2026-09-01') : null;
    const out = { classification: r.classification, determination_id: det?.id ?? null, confidence: r.confidence, rationale: r.rationale };
    expect(validateAgainstSchema(out, classifySchema).ok).toBe(true);
  });

  it('classify output validates even when a non-strict provider omits determination_id', () => {
    const modelOut = { classification: 'Inside Wireman (Electrician)', confidence: 0.88, rationale: 'matched' };
    expect(validateAgainstSchema(modelOut, classifySchema).ok).toBe(true);
  });

  it('explain output validates against explainSchema', () => {
    const flags = validatePayroll([
      { workerName: 'A', classification: 'Carpenter', base: 45, fringe: 30, days: [8, 8, 10, 8, 8, 2, 0], apprentice: false },
    ]);
    expect(validateAgainstSchema(explainFlags({ flags }), explainSchema).ok).toBe(true);
  });

  it('ingest output validates against visionExtractSchema', () => {
    const csv = 'Name,Classification,Mon,Tue,Wed,Thu,Fri,Sat,Sun\nA,Laborer,8,8,8,8,8,0,0\n';
    const out = ingestTimesheet({ text: csv });
    expect(validateAgainstSchema({ rows: out.rows }, visionExtractSchema).ok).toBe(true);
  });

  it('parse-determination output validates against parseDeterminationSchema (hit and miss)', () => {
    const ctx = { county: 'Alameda', cycleId: 'c', effectiveOn: '2026-08-22', sourceUrl: 'u' };
    const html =
      '<table><tr><th>Classification</th><th>Basic Hourly</th><th>Health &amp; Welfare</th></tr>' +
      '<tr><td>Inside Wireman</td><td>$52.00</td><td>$28.00</td></tr></table>';
    const hit = parseDeterminationFeature({ provider: 'dir', text: html, ctx });
    expect(validateAgainstSchema(hit, parseDeterminationSchema).ok).toBe(true);
    const miss = parseDeterminationFeature({ provider: 'dir', text: '<p>nope</p>', ctx });
    expect(validateAgainstSchema(miss, parseDeterminationSchema).ok).toBe(true);
  });

  it('draft-audit projection validates against draftSchema', () => {
    const r = assembleAuditResponse({
      request: { fromParty: 'DIR', requestText: 'x', receivedOn: '2026-11-20', status: 'open', projectName: 'P', awardingBody: 'A', clientName: 'C' },
      requestedWeeks: ['2026-11-07'],
      payrolls: [{ payrollId: 'p1', payrollNumber: 1, weekEnding: '2026-11-07', status: 'certified', cprPaths: ['cpr/p1.csv'] }],
      asOf: '2026-11-25',
    });
    const projection = { cover_text: r.coverText, included: r.documentSet.map((d) => d.label) };
    expect(validateAgainstSchema(projection, draftSchema).ok).toBe(true);
  });

  it('resolveProvider defaults to deterministic when AI_PROVIDER is unset', () => {
    const saved = process.env.AI_PROVIDER;
    delete process.env.AI_PROVIDER;
    try {
      expect(resolveProvider('classify')).toBe('deterministic');
      expect(resolveProvider('vision_extract')).toBe('deterministic');
    } finally {
      if (saved !== undefined) process.env.AI_PROVIDER = saved;
    }
  });
});

// The hard non-negotiable: AI never certifies, files, or posts. Assert no file in
// the AI layer references any certify/file/post code path. This is a structural
// guard that survives refactors.
describe('AI never certifies, files, or posts (source guard)', () => {
  const FORBIDDEN = [
    'certify_payroll',
    'submit_for_review',
    'postJournalEntry',
    'claimAndPost',
    'buildJournalEntry',
    'buildLcpCsv',
    'buildEcprXml',
    'buildWh347',
    "from('payroll_lines')",
  ];

  function walk(dir: string): string[] {
    const out: string[] = [];
    let entries: string[] = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return out;
    }
    for (const e of entries) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) out.push(...walk(p));
      else if (p.endsWith('.ts') || p.endsWith('.tsx')) out.push(p);
    }
    return out;
  }

  it('no AI module or route touches a certify/file/post path', () => {
    const roots = [join(process.cwd(), 'lib', 'ai'), join(process.cwd(), 'app', 'api', 'ai')];
    const files = roots.flatMap(walk);
    expect(files.length).toBeGreaterThan(0);
    const offenders: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const bad of FORBIDDEN) {
        if (src.includes(bad)) offenders.push(`${f}: ${bad}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
