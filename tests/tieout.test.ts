import { describe, it, expect } from 'vitest';
import { computeEntry, computePayroll, validatePayroll } from '@/lib/engine';
import { amountStringToCents } from '@/lib/money';
import { buildLcpCsv, LCPTRACKER_COLUMNS } from '@/lib/integrations/lcptracker';
import { buildEcprXml } from '@/lib/integrations/ecpr';
import { buildWh347Csv } from '@/lib/integrations/wh347';
import { buildJournalEntry, journalEntryTotalsCents } from '@/lib/integrations/qbo';
import {
  CEDAR_CREEK_LINES,
  CEDAR_CREEK_CONTEXT,
  DEMO_QBO_MAPPING,
  cedarCreekComputed,
  parseCsv,
} from './fixtures';

function grossSumFromXml(xml: string): { sumCents: number; count: number } {
  const matches = [...xml.matchAll(/<GrossWages>([\d.]+)<\/GrossWages>/g)];
  return {
    sumCents: matches.reduce((a, m) => a + amountStringToCents(m[1]), 0),
    count: matches.length,
  };
}

describe('Tie-out invariant 1: CPR total == sum of line grosses == engine output', () => {
  it('holds with zero penny drift', () => {
    const c = cedarCreekComputed();
    const sumLines = c.lines.reduce((a, l) => a + l.grossCents, 0);
    expect(sumLines).toBe(c.totals.grossCents);

    // Independent recompute straight from the engine primitive.
    const independent = CEDAR_CREEK_LINES.reduce(
      (a, l) => a + computeEntry(l.days, l.base, l.fringe).grossCents,
      0,
    );
    expect(independent).toBe(c.totals.grossCents);
  });
});

describe('Tie-out invariant 2: QuickBooks journal entry balances and ties to gross', () => {
  it('debits == credits, job debits == gross, every line tagged', () => {
    const c = cedarCreekComputed();
    const je = buildJournalEntry(c, DEMO_QBO_MAPPING, { docNumber: 'PR-14' });

    const { debitCents, creditCents } = journalEntryTotalsCents(je);
    expect(debitCents).toBe(creditCents);

    // Job-wage debit + job-fringe debit == CPR total gross.
    const jobDebits = je.Line.filter((l) => l.JournalEntryLineDetail.PostingType === 'Debit').reduce(
      (a, l) => a + amountStringToCents(l.Amount.toFixed(2)),
      0,
    );
    expect(jobDebits).toBe(c.totals.grossCents);

    // Every line carries the project sub-customer and the Public Works class.
    for (const l of je.Line) {
      expect(l.JournalEntryLineDetail.Entity.EntityRef.value).toBe(DEMO_QBO_MAPPING.subCustomerRef);
      expect(l.JournalEntryLineDetail.ClassRef.value).toBe(DEMO_QBO_MAPPING.classRef);
    }
  });
});

describe('Tie-out invariant 3: LCPtracker CSV column sums == CPR footer totals', () => {
  it('ST, OT, DT hours and gross all tie out', () => {
    const c = cedarCreekComputed();
    const csv = buildLcpCsv(CEDAR_CREEK_CONTEXT, c);
    const rows = parseCsv(csv);
    const header = rows[0];
    expect(header).toEqual([...LCPTRACKER_COLUMNS]);
    const col = (name: string) => header.indexOf(name);

    const data = rows.slice(1).filter((r) => r.length === header.length && r[0] !== '');
    expect(data.length).toBe(c.lines.length);

    let st = 0;
    let ot = 0;
    let dt = 0;
    let grossCents = 0;
    for (const r of data) {
      st += parseFloat(r[col('STHours')]);
      ot += parseFloat(r[col('OTHours')]);
      dt += parseFloat(r[col('DTHours')]);
      grossCents += amountStringToCents(r[col('GrossPay')]);
    }
    expect(st).toBeCloseTo(c.totals.stHours, 5);
    expect(ot).toBeCloseTo(c.totals.otHours, 5);
    expect(dt).toBeCloseTo(c.totals.dtHours, 5);
    expect(grossCents).toBe(c.totals.grossCents);
  });
});

describe('Tie-out invariant 4: DIR eCPR XML GrossWages sum == CPR total gross', () => {
  it('sums to the penny across all employees', () => {
    const c = cedarCreekComputed();
    const xml = buildEcprXml(CEDAR_CREEK_CONTEXT, c);
    const { sumCents, count } = grossSumFromXml(xml);
    expect(count).toBe(c.lines.length);
    expect(sumCents).toBe(c.totals.grossCents);
  });

  it('WH-347 gross amount earned also ties to the CPR total', () => {
    const c = cedarCreekComputed();
    const csv = buildWh347Csv(CEDAR_CREEK_CONTEXT, c);
    const rows = parseCsv(csv);
    const header = rows.find((r) => r[0] === 'Name');
    expect(header).toBeDefined();
    const idx = header!.indexOf('GrossAmountEarned');
    const data = rows.filter((r) => r.length === header!.length && r[0] !== 'Name' && !r[0].startsWith('#'));
    const sum = data.reduce((a, r) => a + amountStringToCents(r[idx]), 0);
    expect(sum).toBe(c.totals.grossCents);
  });
});

describe('Tie-out invariant 6: QuickBooks journal splits map to engine components', () => {
  it('job wages debit == base pay, job fringe debit == fringe pay, credits mirror, and base+fringe == gross', () => {
    const c = cedarCreekComputed();
    const je = buildJournalEntry(c, DEMO_QBO_MAPPING, { docNumber: 'PR-14' });
    const amt = (ref: string, type: 'Debit' | 'Credit') =>
      je.Line.filter(
        (l) => l.JournalEntryLineDetail.AccountRef.value === ref && l.JournalEntryLineDetail.PostingType === type,
      ).reduce((a, l) => a + amountStringToCents(l.Amount.toFixed(2)), 0);

    expect(amt(DEMO_QBO_MAPPING.jobWagesAccountRef, 'Debit')).toBe(c.totals.basePayCents);
    expect(amt(DEMO_QBO_MAPPING.jobFringeAccountRef, 'Debit')).toBe(c.totals.fringePayCents);
    expect(amt(DEMO_QBO_MAPPING.wagesPayableAccountRef, 'Credit')).toBe(c.totals.basePayCents);
    expect(amt(DEMO_QBO_MAPPING.fringePayableAccountRef, 'Credit')).toBe(c.totals.fringePayCents);
    expect(c.totals.basePayCents + c.totals.fringePayCents).toBe(c.totals.grossCents);
  });
});

describe('Tie-out invariant 7: every CPR line is internally consistent to the cent', () => {
  it('line base == reg+ot+dt, line gross == base+fringe, and line sums equal the totals', () => {
    const c = cedarCreekComputed();
    for (const l of c.lines) {
      expect(l.basePayCents).toBe(l.regPayCents + l.otPayCents + l.dtPayCents);
      expect(l.grossCents).toBe(l.regPayCents + l.otPayCents + l.dtPayCents + l.fringePayCents);
    }
    const sumBase = c.lines.reduce((a, l) => a + l.basePayCents, 0);
    const sumFringe = c.lines.reduce((a, l) => a + l.fringePayCents, 0);
    const sumReg = c.lines.reduce((a, l) => a + l.regPayCents, 0);
    const sumOt = c.lines.reduce((a, l) => a + l.otPayCents, 0);
    const sumDt = c.lines.reduce((a, l) => a + l.dtPayCents, 0);
    expect(sumBase).toBe(c.totals.basePayCents);
    expect(sumFringe).toBe(c.totals.fringePayCents);
    expect(sumReg).toBe(c.totals.regPayCents);
    expect(sumOt).toBe(c.totals.otPayCents);
    expect(sumDt).toBe(c.totals.dtPayCents);
  });
});

describe('Tie-out invariant 8: payrolls that trigger the compliance flags still tie out', () => {
  // The compliance corrections changed only the validation flags and labels, not
  // the pay math. This pins that: a six-day 48-hour week (raises the new
  // weekly_overtime flag) plus an apprentice line still reconciles to the cent.
  const inputs = [
    { workerName: 'Six-day laborer', classification: 'Laborer, Group 1', base: 38, fringe: 24.5, days: [8, 8, 8, 8, 8, 8, 0], apprentice: false },
    { workerName: 'Apprentice', classification: 'Apprentice Carpenter', base: 31.5, fringe: 30, days: [8, 8, 8, 0, 0, 0, 0], apprentice: true },
  ];

  it('raises the weekly_overtime review flag for this scenario', () => {
    expect(validatePayroll(inputs).some((f) => f.code === 'weekly_overtime')).toBe(true);
  });

  it('CPR gross equals the sum of line grosses and an independent engine recompute, per line too', () => {
    const c = computePayroll(inputs);
    expect(c.lines.reduce((a, l) => a + l.grossCents, 0)).toBe(c.totals.grossCents);
    const independent = inputs.reduce((a, l) => a + computeEntry(l.days, l.base, l.fringe).grossCents, 0);
    expect(independent).toBe(c.totals.grossCents);
    for (const l of c.lines) {
      expect(l.basePayCents).toBe(l.regPayCents + l.otPayCents + l.dtPayCents);
      expect(l.grossCents).toBe(l.basePayCents + l.fringePayCents);
    }
  });

  it('the QuickBooks journal for this payroll still balances and ties to gross', () => {
    const c = computePayroll(inputs);
    const je = buildJournalEntry(c, DEMO_QBO_MAPPING, { docNumber: 'PR-RT' });
    const { debitCents, creditCents } = journalEntryTotalsCents(je);
    expect(debitCents).toBe(creditCents);
    expect(debitCents).toBe(c.totals.grossCents);
  });
});

describe('Tie-out invariant 5: a certified payroll snapshot is immutable', () => {
  it('a later rate change does not alter the snapshot or its exports', () => {
    // The certified snapshot (what certify_payroll stores in computed_json).
    const snapshot = JSON.parse(JSON.stringify(cedarCreekComputed())) as ReturnType<typeof cedarCreekComputed>;

    // A determination rate change (carpenter base 45 -> 50) recomputed live.
    const changed = CEDAR_CREEK_LINES.map((l) =>
      l.classification.startsWith('Carpenter') ? { ...l, base: 50 } : l,
    );
    const live = computePayroll(changed);

    // Live differs, proving the rate change is real...
    expect(live.totals.grossCents).not.toBe(snapshot.totals.grossCents);

    // ...yet the export built from the frozen snapshot still ties to the snapshot.
    const xml = buildEcprXml(CEDAR_CREEK_CONTEXT, snapshot);
    expect(grossSumFromXml(xml).sumCents).toBe(snapshot.totals.grossCents);

    const csv = buildLcpCsv(CEDAR_CREEK_CONTEXT, snapshot);
    const rows = parseCsv(csv).slice(1).filter((r) => r[0] !== '');
    const header = parseCsv(csv)[0];
    const gi = header.indexOf('GrossPay');
    const csvGross = rows.reduce((a, r) => a + amountStringToCents(r[gi]), 0);
    expect(csvGross).toBe(snapshot.totals.grossCents);
  });
});
