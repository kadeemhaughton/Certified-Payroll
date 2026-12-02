// Labor Code 1776 response clock. The firm must produce certified payroll records
// within ten days of a request. This module is pure and timezone-free: dates are
// ISO 'YYYY-MM-DD' strings parsed as UTC, and the current date (asOf) is injected
// so there is no hidden wall-clock read.
//
// DEFAULT: ten CALENDAR days (the stricter, earlier deadline, consistent with the
// $100 per worker per calendar-day late-record penalty the engine encodes). The
// count and any weekend/holiday roll are a legal question (calendar vs business
// days, and CCP 12a). They are isolated here so a confirmed answer is a one-line
// change; the holiday calendar is off by default so no rule is invented. See the
// README Phase 2 note.
import Decimal from 'decimal.js';

export const LC1776_RESPONSE_DAYS = 10;
export const AUDIT_AT_RISK_DAYS = 3;

function parseUtc(iso: string): number {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  return Date.UTC(y, m - 1, d);
}

function toIso(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const DAY_MS = 86_400_000;

export function addDays(iso: string, days: number): string {
  return toIso(parseUtc(iso) + days * DAY_MS);
}

export function dayDiff(fromIso: string, toIsoDate: string): number {
  // Whole days from fromIso to toIsoDate (toIsoDate - fromIso).
  return Math.round((parseUtc(toIsoDate) - parseUtc(fromIso)) / DAY_MS);
}

// due_on = received_on + 10 calendar days. Mirrors the SQL (received_on + 10) in
// migration 0005; the integration test asserts the two agree.
export function computeDueOn(receivedOn: string, responseDays: number = LC1776_RESPONSE_DAYS): string {
  return addDays(receivedOn, responseDays);
}

export type AuditClockLevel = 'on_track' | 'at_risk' | 'overdue' | 'closed';

export interface AuditClockStatus {
  level: AuditClockLevel;
  daysRemaining: number; // due_on - asOf; negative when past due
  overdueDays: number; // max(0, -daysRemaining)
}

export function auditClockStatus(
  dueOn: string,
  asOf: string,
  closed: boolean,
  atRiskDays: number = AUDIT_AT_RISK_DAYS,
): AuditClockStatus {
  if (closed) {
    return { level: 'closed', daysRemaining: dayDiff(asOf, dueOn), overdueDays: 0 };
  }
  const daysRemaining = dayDiff(asOf, dueOn);
  if (daysRemaining < 0) {
    return { level: 'overdue', daysRemaining, overdueDays: -daysRemaining };
  }
  if (daysRemaining <= atRiskDays) {
    return { level: 'at_risk', daysRemaining, overdueDays: 0 };
  }
  return { level: 'on_track', daysRemaining, overdueDays: 0 };
}

// Reference late-record penalty: $100 per worker per calendar day late. Returns
// whole dollars (the figure is always an integer); the worker count must come
// from the payrolls in scope, never invented. Expressed with decimal.js for
// consistency with the money layer even though the result is integral.
export function lateRecordPenaltyDollars(workers: number, daysLate: number): number {
  return new Decimal(workers).times(daysLate).times(100).toNumber();
}
