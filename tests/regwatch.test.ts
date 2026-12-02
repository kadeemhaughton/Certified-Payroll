import { describe, it, expect } from 'vitest';
import { contentHash, normalizeForHash, flagContentHash } from '@/lib/regwatch/hash';
import { diffDetermination, hasChange } from '@/lib/regwatch/diff';
import { selectCycleForBidDate } from '@/lib/regwatch/cycle';
import { selectDeterminationForLine, revalidateOpenPayrolls } from '@/lib/regwatch/select';
import { parseDirCountyTable, parseDirCurrencyToCents } from '@/lib/regwatch/parse-dir';
import { parseSamWd } from '@/lib/regwatch/parse-sam';
import { buildWatchTargets } from '@/lib/regwatch/targets';
import { qboDocNumber, qboRequestId } from '@/lib/integrations/qbo';
import type { InForceDetermination, RateCandidate } from '@/lib/regwatch/types';

describe('contentHash normalization', () => {
  it('ignores incidental whitespace', () => {
    expect(contentHash('Carpenter   45.00')).toBe(contentHash('Carpenter 45.00'));
  });
  it('ignores volatile boilerplate (timestamps, page numbers, comments)', () => {
    const a = 'Last updated: 2026-12-01 10:00\nCarpenter 45.00\nPage 1 of 3';
    const b = 'Last updated: 2026-12-02 11:30\nCarpenter 45.00\nPage 1 of 4';
    expect(contentHash(a)).toBe(contentHash(b));
  });
  it('detects a real rate change', () => {
    expect(contentHash('Carpenter 45.00')).not.toBe(contentHash('Carpenter 46.00'));
  });
  it('normalizeForHash strips comments', () => {
    expect(normalizeForHash('a <!-- x --> b')).toBe('a b');
  });
});

describe('diffDetermination', () => {
  const inForce: InForceDetermination = {
    id: 'd1',
    craft: 'Carpenter',
    classification: 'Carpenter (Journeyman)',
    county: 'Sacramento',
    effectiveOn: '2026-09-01',
    baseRateCents: 4500,
    fringeRateCents: 3000,
  };
  const base = (over: Partial<RateCandidate>): RateCandidate => ({
    provider: 'dir',
    craft: 'Carpenter',
    classification: 'Carpenter (Journeyman)',
    county: 'Sacramento',
    effectiveOn: '2026-09-01',
    baseRateCents: 4500,
    fringeRateCents: 3000,
    ...over,
  });

  it('is empty when nothing changed', () => {
    expect(hasChange(diffDetermination(inForce, base({})))).toBe(false);
  });
  it('flags a base-rate change only', () => {
    const d = diffDetermination(inForce, base({ baseRateCents: 4650 }));
    expect(d.baseRateCents).toEqual({ from: 4500, to: 4650 });
    expect(d.fringeRateCents).toBeUndefined();
  });
  it('flags a new predetermined increase', () => {
    const d = diffDetermination(inForce, base({ predeterminedIncreases: [{ effectiveOn: '2027-03-04', baseRateCents: 4800 }] }));
    expect(d.predeterminedIncreases).toBeDefined();
  });
  it('treats a brand-new classification as a change', () => {
    expect(hasChange(diffDetermination(null, base({})))).toBe(true);
  });
  it('detects an expiration-only change', () => {
    const d = diffDetermination(inForce, base({ expiresOn: '2027-06-30' }));
    expect(d.expiresOn).toEqual({ from: null, to: '2027-06-30' });
  });
});

describe('selectCycleForBidDate (DIR Feb 22 / Aug 22 cycles)', () => {
  it('a bid in the Feb issue-to-effective window uses the prior Aug cycle and is flagged', () => {
    const feb = selectCycleForBidDate('2026-02-22');
    expect(feb.cycleId).toBe('2025-2');
    expect(feb.nearBoundary).toBe(true);
    const mar2 = selectCycleForBidDate('2026-03-02');
    expect(mar2.cycleId).toBe('2025-2');
    expect(mar2.nearBoundary).toBe(true);
  });
  it('on the spring effective date it switches to this year cycle 1', () => {
    const d = selectCycleForBidDate('2026-03-04'); // 2026 is non-leap, effective Mar 4
    expect(d.cycleId).toBe('2026-1');
    expect(d.nearBoundary).toBe(false);
  });
  it('a leap-year spring effective date is Mar 3', () => {
    expect(selectCycleForBidDate('2028-03-03').cycleId).toBe('2028-1');
    expect(selectCycleForBidDate('2028-03-02').cycleId).toBe('2027-2');
  });
  it('the Aug window is flagged and Sep 1 switches to cycle 2', () => {
    expect(selectCycleForBidDate('2026-08-22').cycleId).toBe('2026-1');
    expect(selectCycleForBidDate('2026-08-22').nearBoundary).toBe(true);
    const sep = selectCycleForBidDate('2026-09-01');
    expect(sep.cycleId).toBe('2026-2');
    expect(sep.nearBoundary).toBe(false);
  });
  it('a far-past bid resolves within its own year', () => {
    expect(selectCycleForBidDate('2015-05-01').cycleId).toBe('2015-1');
  });
});

describe('selectDeterminationForLine / revalidateOpenPayrolls', () => {
  const dets: InForceDetermination[] = [
    { id: 'v1', craft: 'Carpenter', classification: 'Carpenter (Journeyman)', county: 'Sacramento', effectiveOn: '2026-03-04', baseRateCents: 4400, fringeRateCents: 3000 },
    { id: 'v2', craft: 'Carpenter', classification: 'Carpenter (Journeyman)', county: 'Sacramento', effectiveOn: '2026-09-01', baseRateCents: 4500, fringeRateCents: 3000 },
    { id: 'v3future', craft: 'Carpenter', classification: 'Carpenter (Journeyman)', county: 'Sacramento', effectiveOn: '2027-03-04', baseRateCents: 4800, fringeRateCents: 3000 },
  ];

  it('picks the newest effective version on or before the week', () => {
    const chosen = selectDeterminationForLine(
      { craft: 'Carpenter', classification: 'Carpenter (Journeyman)', county: 'Sacramento' },
      dets,
      '2026-11-29',
    );
    expect(chosen?.id).toBe('v2'); // not the future-dated v3
  });

  it('flags a draft on a superseded rate and skips certified payrolls', () => {
    const flags = revalidateOpenPayrolls(
      [
        {
          payrollId: 'p-draft',
          payrollNumber: 14,
          weekEnding: '2026-11-29',
          status: 'draft',
          lines: [
            { lineId: 'l1', craft: 'Carpenter', classification: 'Carpenter (Journeyman)', county: 'Sacramento', currentDeterminationId: 'v1', currentBaseRateCents: 4400, currentFringeRateCents: 3000 },
          ],
        },
        {
          payrollId: 'p-cert',
          payrollNumber: 13,
          weekEnding: '2026-11-29',
          status: 'certified',
          lines: [
            { lineId: 'lc', craft: 'Carpenter', classification: 'Carpenter (Journeyman)', county: 'Sacramento', currentDeterminationId: 'v1', currentBaseRateCents: 4400, currentFringeRateCents: 3000 },
          ],
        },
      ],
      dets,
    );
    expect(flags).toHaveLength(1);
    expect(flags[0].payrollId).toBe('p-draft');
    expect(flags[0].toDeterminationId).toBe('v2');
    expect(flags[0].toBaseRateCents).toBe(4500);
  });
});

describe('parseDirCountyTable / parseDirCurrencyToCents', () => {
  const ctx = { county: 'Sacramento', cycleId: '2026-2', effectiveOn: '2026-09-01', sourceUrl: 'https://www.dir.ca.gov/OPRL/2026-2/PWD/Determinations/Subtrades/SAC.html' };
  const html = `
    <table>
      <tr><th>Classification</th><th>Basic Hourly Rate</th><th>Health &amp; Welfare</th><th>Pension</th><th>Vacation/Holiday</th><th>Training</th><th>Expiration Date</th></tr>
      <tr><td>Carpenter (Journeyman)</td><td>$45.00</td><td>$12.00</td><td>$10.00</td><td>$5.00</td><td>$3.00</td><td>2027-06-30</td></tr>
      <tr><td>Cement Mason</td><td>$40.00</td><td>$14.00</td><td>$8.00</td><td>$4.00</td><td>$2.00</td><td>2027-06-30</td></tr>
    </table>`;

  it('parses currency to integer cents with no float drift', () => {
    expect(parseDirCurrencyToCents('$45.00')).toBe(4500);
    expect(parseDirCurrencyToCents('1,234.57')).toBe(123457);
    expect(parseDirCurrencyToCents('')).toBe(0);
  });

  it('maps columns and sums the fringe components', () => {
    const res = parseDirCountyTable(html, ctx);
    expect(res.parseShapeOk).toBe(true);
    expect(res.rows).toHaveLength(2);
    const carp = res.rows.find((r) => r.classification.startsWith('Carpenter'))!;
    expect(carp.baseRateCents).toBe(4500);
    expect(carp.fringeRateCents).toBe(3000); // 1200 + 1000 + 500 + 300
    expect(carp.effectiveOn).toBe('2026-09-01');
    expect(carp.expiresOn).toBe('2027-06-30');
  });

  it('returns parseShapeOk=false on layout drift (no base-rate column)', () => {
    const drifted = '<table><tr><th>Trade</th><th>Amount</th></tr><tr><td>Carpenter</td><td>$45.00</td></tr></table>';
    const res = parseDirCountyTable(drifted, ctx);
    expect(res.parseShapeOk).toBe(false);
    expect(res.rows).toHaveLength(0);
  });

  it('does not double-count a combined fringe column', () => {
    // One combined "Health, Welfare & Pension" column matches two keyword groups;
    // it must be summed once.
    const combined = `
      <table>
        <tr><th>Classification</th><th>Basic Hourly Rate</th><th>Health, Welfare &amp; Pension</th><th>Vacation/Holiday</th><th>Training</th></tr>
        <tr><td>Carpenter (Journeyman)</td><td>$45.00</td><td>$22.00</td><td>$5.00</td><td>$3.00</td></tr>
      </table>`;
    const res = parseDirCountyTable(combined, ctx);
    expect(res.parseShapeOk).toBe(true);
    expect(res.rows[0].baseRateCents).toBe(4500);
    expect(res.rows[0].fringeRateCents).toBe(3000); // 2200 + 500 + 300, combined column once
  });
});

describe('flagContentHash (per-candidate dedup key)', () => {
  it('differs by classification and matches on identical inputs', () => {
    const a = flagContentHash(['page', 'Carpenter (Journeyman)', 4500, 3000, '2026-09-01']);
    const b = flagContentHash(['page', 'Cement Mason', 4000, 2800, '2026-09-01']);
    const aAgain = flagContentHash(['page', 'Carpenter (Journeyman)', 4500, 3000, '2026-09-01']);
    expect(a).not.toBe(b);
    expect(a).toBe(aAgain);
  });
});

describe('parseSamWd (version-tolerant DBRA .txt)', () => {
  const ctx = { county: 'Sacramento', wdNumber: 'CA20240001', wdRevision: '12', effectiveOn: '2024-01-05', sourceUrl: 'https://sam.gov/wage-determinations' };
  const good = `GENERAL DECISION: CA20240001  SUPERSEDED DECISION
                 Rates          Fringes
LABORER (Common or General)....$ 30.00   15.50
CARPENTER....$ 45.00   30.00
`;

  it('parses classification rate lines when the RATES/FRINGES header is present', () => {
    const res = parseSamWd(good, ctx);
    expect(res.parseShapeOk).toBe(true);
    expect(res.rows).toHaveLength(2);
    const lab = res.rows.find((r) => r.classification.startsWith('LABORER'))!;
    expect(lab.baseRateCents).toBe(3000);
    expect(lab.fringeRateCents).toBe(1550);
    expect(lab.wdNumber).toBe('CA20240001');
    expect(lab.expiresOn).toBeNull();
  });

  it('returns parseShapeOk=false on drift (missing the column header)', () => {
    const drifted = 'SOME NEW FORMAT\nLaborer 30.00 15.50\n';
    const res = parseSamWd(drifted, ctx);
    expect(res.parseShapeOk).toBe(false);
    expect(res.rows).toHaveLength(0);
  });
});

describe('buildWatchTargets', () => {
  const projects = [
    { id: 'p1', county: 'Sacramento', bidAdvertisedOn: '2026-09-15' },
    { id: 'p2', county: 'Sacramento', bidAdvertisedOn: '2026-10-01' },
    { id: 'p3', county: 'Alameda', bidAdvertisedOn: '2026-09-15' },
  ];
  it('collapses overlapping projects and keeps distinct counties separate', () => {
    const targets = buildWatchTargets(projects, [
      { projectId: 'p1', craft: 'Carpenter', classification: 'Carpenter (Journeyman)' },
      { projectId: 'p2', craft: 'Carpenter', classification: 'Carpenter (Journeyman)' }, // same county+cycle -> collapses
      { projectId: 'p3', craft: 'Carpenter', classification: 'Carpenter (Journeyman)' }, // different county
    ]);
    expect(targets).toHaveLength(2);
    expect(targets.every((t) => t.cycleId === '2026-2')).toBe(true);
    expect(new Set(targets.map((t) => t.county))).toEqual(new Set(['Sacramento', 'Alameda']));
  });
});

describe('QBO idempotency identifiers', () => {
  it('DocNumber is per-payroll unique (no cross-project realm collision) and Request-Id is stable', () => {
    expect(qboDocNumber('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 14)).toBe('PR-14-aaaaaa');
    // Same payroll number, different payroll -> different DocNumber.
    expect(qboDocNumber('ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee', 14)).toBe('PR-14-ffffff');
    expect(qboRequestId('abc-123')).toBe('plumbline-abc-123');
  });
});
