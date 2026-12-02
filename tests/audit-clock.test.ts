import { describe, it, expect } from 'vitest';
import {
  computeDueOn,
  auditClockStatus,
  addDays,
  dayDiff,
  lateRecordPenaltyDollars,
  LC1776_RESPONSE_DAYS,
} from '@/lib/compliance/audit-clock';

describe('Labor Code 1776 due date (10 calendar days)', () => {
  it('adds ten calendar days, UTC and DST-free', () => {
    expect(computeDueOn('2026-03-02')).toBe('2026-03-12');
    expect(computeDueOn('2026-02-25')).toBe('2026-03-07');
    expect(computeDueOn('2028-02-25')).toBe('2028-03-06'); // 2028 is a leap year
    expect(computeDueOn('2026-12-26')).toBe('2027-01-05'); // crosses the year
  });

  it('LC1776_RESPONSE_DAYS is the single knob', () => {
    expect(LC1776_RESPONSE_DAYS).toBe(10);
    expect(computeDueOn('2026-03-02', 10)).toBe('2026-03-12');
  });

  it('date helpers are timezone-free', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(dayDiff('2026-03-02', '2026-03-12')).toBe(10);
    expect(dayDiff('2026-03-12', '2026-03-02')).toBe(-10);
  });
});

describe('audit clock status transitions', () => {
  const due = '2026-03-12';
  it('on_track well before the deadline', () => {
    const s = auditClockStatus(due, '2026-03-02', false);
    expect(s.level).toBe('on_track');
    expect(s.daysRemaining).toBe(10);
  });
  it('at_risk within the threshold', () => {
    expect(auditClockStatus(due, '2026-03-10', false).level).toBe('at_risk');
  });
  it('at_risk on the due date (zero days left)', () => {
    const s = auditClockStatus(due, '2026-03-12', false);
    expect(s.level).toBe('at_risk');
    expect(s.daysRemaining).toBe(0);
  });
  it('overdue the day after, with overdueDays', () => {
    const s = auditClockStatus(due, '2026-03-13', false);
    expect(s.level).toBe('overdue');
    expect(s.overdueDays).toBe(1);
  });
  it('closed overrides any timing', () => {
    expect(auditClockStatus(due, '2026-03-13', true).level).toBe('closed');
  });
  it('cross-timezone determinism (pure string dates)', () => {
    // The function never reads the wall clock, so the same inputs always agree.
    expect(auditClockStatus(due, '2026-03-11', false)).toEqual(
      auditClockStatus(due, '2026-03-11', false),
    );
  });
});

describe('late-record penalty reference figure', () => {
  it('is $100 per worker per day, in whole dollars', () => {
    expect(lateRecordPenaltyDollars(5, 10)).toBe(5000);
    expect(lateRecordPenaltyDollars(0, 10)).toBe(0);
  });
});
