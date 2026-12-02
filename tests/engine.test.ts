import { describe, it, expect } from 'vitest';
import {
  computeDay,
  computeEntry,
  computePayroll,
  validatePayroll,
  fringeCredit,
  latePenalty,
  apprenticeMinimum,
} from '@/lib/engine';
import { centsToAmountString } from '@/lib/money';

describe('validatePayroll missing_rate guard', () => {
  it('flags a line with hours but no resolved rate as critical', () => {
    const flags = validatePayroll([
      { workerName: 'Z', classification: 'Unknown', base: 0, fringe: 0, days: [8, 8, 8, 8, 8, 0, 0], apprentice: false },
    ]);
    const f = flags.find((x) => x.code === 'missing_rate');
    expect(f).toBeDefined();
    expect(f?.level).toBe('crit');
  });

  it('does not flag missing_rate when the line has a rate', () => {
    const flags = validatePayroll([
      { workerName: 'A', classification: 'Carpenter', base: 45, fringe: 30, days: [8, 8, 8, 8, 8, 0, 0], apprentice: false },
    ]);
    expect(flags.some((x) => x.code === 'missing_rate')).toBe(false);
  });

  it('does not flag a zero-hours line with no rate (nothing worked, nothing owed)', () => {
    const flags = validatePayroll([
      { workerName: 'Z', classification: 'Unknown', base: 0, fringe: 0, days: [0, 0, 0, 0, 0, 0, 0], apprentice: false },
    ]);
    expect(flags.some((x) => x.code === 'missing_rate')).toBe(false);
  });
});

describe('validatePayroll overtime scope and apprentice-ratio basis', () => {
  it('flags weekly overtime when straight-time hours exceed 40 (six 8-hour days)', () => {
    const flags = validatePayroll([
      { workerName: 'W', classification: 'Laborer', base: 38, fringe: 24.5, days: [8, 8, 8, 8, 8, 8, 0], apprentice: false },
    ]);
    const f = flags.find((x) => x.code === 'weekly_overtime');
    expect(f).toBeDefined();
    expect(f?.level).toBe('warn');
  });

  it('does not flag weekly overtime when the daily rule already covered the over-40 hours (five 9-hour days)', () => {
    const flags = validatePayroll([
      { workerName: 'W', classification: 'Laborer', base: 38, fringe: 24.5, days: [9, 9, 9, 9, 9, 0, 0], apprentice: false },
    ]);
    expect(flags.some((x) => x.code === 'weekly_overtime')).toBe(false);
  });

  it('bases the apprentice ratio on straight-time hours, so overtime does not inflate the journeyman base', () => {
    // Journeyman: five 12-hour days = 40 straight + 20 overtime. Apprentice: 8 straight.
    // Straight-time minimum = 40/5 = 8, met by 8 apprentice straight-time hours.
    const flags = validatePayroll([
      { workerName: 'J', classification: 'Carpenter', base: 45, fringe: 30, days: [12, 12, 12, 12, 12, 0, 0], apprentice: false },
      { workerName: 'A', classification: 'Apprentice Carpenter', base: 31.5, fringe: 30, days: [8, 0, 0, 0, 0, 0, 0], apprentice: true },
    ]);
    expect(flags.find((x) => x.code === 'apprentice_ratio')?.level).toBe('ok');
  });
});

describe('computeDay (California daily split)', () => {
  it('8 straight, 9 to 12 overtime, beyond 12 double time', () => {
    expect(computeDay(8)).toEqual({ st: 8, ot: 0, dt: 0 });
    expect(computeDay(10)).toEqual({ st: 8, ot: 2, dt: 0 });
    expect(computeDay(12)).toEqual({ st: 8, ot: 4, dt: 0 });
    expect(computeDay(14)).toEqual({ st: 8, ot: 4, dt: 2 });
  });
});

describe('computeEntry golden cases (must tie out to the cent)', () => {
  const g = (days: number[], base: number, fringe: number) => computeEntry(days, base, fringe);

  it('carpenter 45/30 [8,8,10,8,8] => ST 40 OT 2 DT 0, gross 3195.00', () => {
    const r = g([8, 8, 10, 8, 8, 0, 0], 45, 30);
    expect(r.st).toBe(40);
    expect(r.ot).toBe(2);
    expect(r.dt).toBe(0);
    expect(r.grossCents).toBe(319500);
    expect(centsToAmountString(r.grossCents)).toBe('3195.00');
  });

  it('52/28 [0,11] => ST 8 OT 3, gross 958.00', () => {
    const r = g([0, 11, 0, 0, 0, 0, 0], 52, 28);
    expect(r.st).toBe(8);
    expect(r.ot).toBe(3);
    expect(r.dt).toBe(0);
    expect(r.grossCents).toBe(95800);
  });

  it('50/30 [12,12,12] => gross 3180.00, daily-vs-weekly delta 300.00', () => {
    const r = g([12, 12, 12, 0, 0, 0, 0], 50, 30);
    expect(r.grossCents).toBe(318000);
    expect(r.dailyDeltaCents).toBe(30000);
  });

  it('46/29 [14] => ST 8 OT 4 DT 2, gross 1234.00', () => {
    const r = g([14, 0, 0, 0, 0, 0, 0], 46, 29);
    expect(r.st).toBe(8);
    expect(r.ot).toBe(4);
    expect(r.dt).toBe(2);
    expect(r.grossCents).toBe(123400);
  });

  it('48/32 [10,8,12,9,8] => ST 40 OT 7 DT 0, gross 3928.00', () => {
    const r = g([10, 8, 12, 9, 8, 0, 0], 48, 32);
    expect(r.st).toBe(40);
    expect(r.ot).toBe(7);
    expect(r.dt).toBe(0);
    expect(r.grossCents).toBe(392800);
  });

  it('40/28 [10,10,10,10] => gross 2880.00, delta 160.00', () => {
    const r = g([10, 10, 10, 10, 0, 0, 0], 40, 28);
    expect(r.grossCents).toBe(288000);
    expect(r.dailyDeltaCents).toBe(16000);
  });
});

describe('fringeCredit / latePenalty / apprenticeMinimum', () => {
  it('fringeCredit(40000,2000,30) => credit 20.00 shortfall 10.00', () => {
    const r = fringeCredit(40000, 2000, 30);
    expect(r.creditCents).toBe(2000);
    expect(r.shortfallCents).toBe(1000);
  });

  it('fringeCredit(33000,2200,30) => credit 15.00', () => {
    expect(fringeCredit(33000, 2200, 30).creditCents).toBe(1500);
  });

  it('latePenalty(5,10) => 5000', () => {
    expect(latePenalty(5, 10)).toBe(5000);
  });

  it('apprenticeMinimum(500) => 100', () => {
    expect(apprenticeMinimum(500)).toBe(100);
  });
});

describe('no penny drift', () => {
  it('sum of rounded line grosses equals the payroll total exactly', () => {
    const inputs = [
      { workerName: 'A', classification: 'Carpenter', base: 45.37, fringe: 30.11, days: [8, 8, 10.5, 8, 8, 0, 0] },
      { workerName: 'B', classification: 'Electrician', base: 52.13, fringe: 28.07, days: [0, 11, 8, 8, 8, 4, 0] },
      { workerName: 'C', classification: 'Laborer', base: 38.99, fringe: 24.53, days: [9.5, 9.5, 9.5, 9.5, 0, 0, 0] },
    ];
    const p = computePayroll(inputs);
    const summed = p.lines.reduce((a, l) => a + l.grossCents, 0);
    expect(summed).toBe(p.totals.grossCents);
    for (const l of p.lines) {
      expect(l.regPayCents + l.otPayCents + l.dtPayCents + l.fringePayCents).toBe(l.grossCents);
    }
  });
});
