// The compliance engine. The logic and formulas are ported verbatim from the
// tested prototype in index.html; the arithmetic is reimplemented in integer
// cents via decimal.js so there is zero penny drift. The rules are unchanged:
//
// California daily overtime: first 8 h/day at straight time; hours 9 to 12 at
// 1.5x the base rate; hours beyond 12 at 2x. Fringe is paid at straight value on
// every hour, overtime included. total_prevailing = base + fringe.
//
//   reg_pay    = st * base
//   ot_pay     = ot * base * 1.5
//   dt_pay     = dt * base * 2
//   fringe_pay = total_hours * fringe
//   gross      = reg_pay + ot_pay + dt_pay + fringe_pay
//
// Each component is rounded half-up to the cent at the line level; lines are then
// summed for payroll totals. The engine is the single source of truth for every
// number in the system. Exports and the QuickBooks journal entry derive from its
// output; nothing recomputes money independently.
import Decimal from 'decimal.js';
import { roundToCents, formatUSD, formatHours } from '@/lib/money';

export const ENGINE_VERSION = '1.0.0';

export interface DaySplit {
  st: number;
  ot: number;
  dt: number;
}

// Split one day's hours into straight / overtime / double time under the
// California daily rule. Verbatim from the prototype.
export function computeDay(h: number): DaySplit {
  const st = Math.min(h, 8);
  const ot = Math.min(Math.max(h - 8, 0), 4);
  const dt = Math.max(h - 12, 0);
  return { st, ot, dt };
}

export interface EntryComputation {
  st: number;
  ot: number;
  dt: number;
  hours: number;
  regPayCents: number;
  otPayCents: number;
  dtPayCents: number;
  basePayCents: number;
  fringePayCents: number;
  grossCents: number;
  dailyDeltaCents: number;
}

// Compute one worker's week from 7 daily hour values and the classification's
// base and fringe rates (in dollars). All money returned as integer cents.
export function computeEntry(days: number[], base: number, fringe: number): EntryComputation {
  let st = 0;
  let ot = 0;
  let dt = 0;
  for (const h of days) {
    const d = computeDay(h);
    st += d.st;
    ot += d.ot;
    dt += d.dt;
  }
  const hours = st + ot + dt;

  const B = new Decimal(base);
  const F = new Decimal(fringe);

  const regPayCents = roundToCents(new Decimal(st).times(B));
  const otPayCents = roundToCents(new Decimal(ot).times(B).times(1.5));
  const dtPayCents = roundToCents(new Decimal(dt).times(B).times(2));
  const fringePayCents = roundToCents(new Decimal(hours).times(F));

  const basePayCents = regPayCents + otPayCents + dtPayCents;
  const grossCents = basePayCents + fringePayCents;

  // Underpayment guard: what the base pay would have been under a weekly-only
  // overtime rule (first 40 straight, remainder at 1.5x, no daily double time).
  // The positive delta is the money the daily rule protects for the worker.
  const weeklyOnlyBaseCents =
    roundToCents(new Decimal(Math.min(hours, 40)).times(B)) +
    roundToCents(new Decimal(Math.max(hours - 40, 0)).times(B).times(1.5));
  const dailyDeltaCents = basePayCents - weeklyOnlyBaseCents;

  return {
    st,
    ot,
    dt,
    hours,
    regPayCents,
    otPayCents,
    dtPayCents,
    basePayCents,
    fringePayCents,
    grossCents,
    dailyDeltaCents,
  };
}

export interface FringeCreditResult {
  creditCents: number;
  shortfallCents: number;
}

// AB 889 annualized fringe credit: credit = annual_benefit_cost / annual_hours.
// Any shortfall against the required fringe is cash in lieu.
export function fringeCredit(annualCost: number, annualHours: number, required: number): FringeCreditResult {
  const credit = annualHours > 0 ? new Decimal(annualCost).div(annualHours) : new Decimal(0);
  const shortfall = Decimal.max(new Decimal(required).minus(credit), 0);
  return {
    creditCents: roundToCents(credit),
    shortfallCents: roundToCents(shortfall),
  };
}

// Late certified-payroll-record penalty reference figure: $100 per worker per day
// late. Returns whole dollars (the figure is always an integer).
export function latePenalty(workers: number, daysLate: number): number {
  return workers * daysLate * 100;
}

// Minimum apprentice hours required: at least one apprentice hour per five
// journeyman hours. Returns hours.
export function apprenticeMinimum(journeymanHours: number): number {
  return journeymanHours / 5;
}

// ---------------------------------------------------------------------------
// Payroll aggregation. computePayroll is the one function that produces the
// canonical payroll snapshot (computed_json) consumed by the CPR, the exports,
// and the QuickBooks journal entry. Totals are the sum of rounded line amounts.
// ---------------------------------------------------------------------------

export interface PayrollLineInput {
  workerName: string;
  classification: string;
  base: number;
  fringe: number;
  days: number[];
  ssnLast4?: string;
  detCode?: string | null;
  county?: string | null;
  apprentice?: boolean;
  workerId?: string | null;
  determinationId?: string | null;
}

export interface PayrollLineComputed extends EntryComputation {
  workerName: string;
  classification: string;
  ssnLast4: string;
  detCode: string | null;
  county: string | null;
  apprentice: boolean;
  workerId: string | null;
  determinationId: string | null;
  days: number[];
  baseRateCents: number;
  fringeRateCents: number;
  otRateCents: number;
  dtRateCents: number;
}

export interface PayrollTotals {
  stHours: number;
  otHours: number;
  dtHours: number;
  totalHours: number;
  regPayCents: number;
  otPayCents: number;
  dtPayCents: number;
  basePayCents: number;
  fringePayCents: number;
  grossCents: number;
  dailyDeltaCents: number;
}

export interface PayrollComputed {
  engineVersion: string;
  lines: PayrollLineComputed[];
  totals: PayrollTotals;
}

export function computePayroll(inputs: PayrollLineInput[]): PayrollComputed {
  const lines: PayrollLineComputed[] = inputs.map((e) => {
    const c = computeEntry(e.days, e.base, e.fringe);
    return {
      ...c,
      workerName: e.workerName,
      classification: e.classification,
      ssnLast4: e.ssnLast4 ?? 'XXXX',
      detCode: e.detCode ?? null,
      county: e.county ?? null,
      apprentice: e.apprentice ?? false,
      workerId: e.workerId ?? null,
      determinationId: e.determinationId ?? null,
      days: e.days.slice(),
      baseRateCents: roundToCents(e.base),
      fringeRateCents: roundToCents(e.fringe),
      otRateCents: roundToCents(new Decimal(e.base).times(1.5)),
      dtRateCents: roundToCents(new Decimal(e.base).times(2)),
    };
  });

  const totals: PayrollTotals = {
    stHours: 0,
    otHours: 0,
    dtHours: 0,
    totalHours: 0,
    regPayCents: 0,
    otPayCents: 0,
    dtPayCents: 0,
    basePayCents: 0,
    fringePayCents: 0,
    grossCents: 0,
    dailyDeltaCents: 0,
  };
  for (const l of lines) {
    totals.stHours += l.st;
    totals.otHours += l.ot;
    totals.dtHours += l.dt;
    totals.totalHours += l.hours;
    totals.regPayCents += l.regPayCents;
    totals.otPayCents += l.otPayCents;
    totals.dtPayCents += l.dtPayCents;
    totals.basePayCents += l.basePayCents;
    totals.fringePayCents += l.fringePayCents;
    totals.grossCents += l.grossCents;
    totals.dailyDeltaCents += l.dailyDeltaCents;
  }

  return { engineVersion: ENGINE_VERSION, lines, totals };
}

// ---------------------------------------------------------------------------
// Deterministic validation. Returns the compliance flags shown before certify.
// This is plain tested code; no model is involved.
// ---------------------------------------------------------------------------

export type FlagLevel = 'ok' | 'info' | 'warn' | 'crit';

export interface ValidationFlag {
  code: string;
  level: FlagLevel;
  message: string;
}

export function validatePayroll(inputs: PayrollLineInput[]): ValidationFlag[] {
  const computed = computePayroll(inputs);
  const flags: ValidationFlag[] = [];

  let otDays = 0;
  let dtDays = 0;
  let weekendHours = 0;
  let apprenticeHours = 0;
  let journeymanHours = 0;

  for (let i = 0; i < inputs.length; i++) {
    const e = inputs[i];
    const l = computed.lines[i];
    weekendHours += (e.days[5] ?? 0) + (e.days[6] ?? 0);
    for (const h of e.days) {
      if (h > 8) otDays++;
      if (h > 12) dtDays++;
    }
    if (l.apprentice) apprenticeHours += l.hours;
    else journeymanHours += l.hours;
  }

  const minApp = apprenticeMinimum(journeymanHours);

  flags.push({
    code: 'daily_overtime',
    level: 'ok',
    message: `Daily overtime applied on ${otDays} worker-day${otDays === 1 ? '' : 's'} over 8 hours${
      dtDays ? `, double time on ${dtDays}` : ''
    }.`,
  });

  if (computed.totals.dailyDeltaCents > 0) {
    flags.push({
      code: 'underpayment_guard',
      level: 'info',
      message: `Underpayment risk avoided: ${formatUSD(
        computed.totals.dailyDeltaCents,
      )} this week versus weekly-only overtime.`,
    });
  } else {
    flags.push({
      code: 'underpayment_guard',
      level: 'ok',
      message: 'Daily overtime rule verified; no difference against weekly-only this week.',
    });
  }

  flags.push({
    code: 'fringe_all_hours',
    level: 'ok',
    message: 'Fringe paid at straight value on all hours, overtime included.',
  });

  flags.push({
    code: 'apprentice_ratio',
    level: apprenticeHours >= minApp ? 'ok' : 'warn',
    message: `Apprentice ratio: ${formatHours(apprenticeHours)} apprentice h against ${formatHours(
      journeymanHours,
    )} journeyman (minimum ${formatHours(minApp)}).`,
  });

  if (weekendHours > 0) {
    flags.push({
      code: 'weekend_premium',
      level: 'warn',
      message:
        'Weekend hours entered: confirm the Saturday or Sunday premium in this determination before certifying.',
    });
  }

  // A line with hours but no resolved wage rate computes to zero pay. That would
  // tie out arithmetically (0 == 0) yet underpay the worker, so it is a critical
  // flag, not a silent pass: the classification must map to a determination
  // before the payroll can be certified.
  const missingRate = computed.lines.filter((l) => l.hours > 0 && l.baseRateCents === 0).map((l) => l.workerName);
  if (missingRate.length > 0) {
    flags.push({
      code: 'missing_rate',
      level: 'crit',
      message: `No wage determination resolved for ${missingRate.length} line${
        missingRate.length === 1 ? '' : 's'
      } with hours (${missingRate.join(', ')}); pay computes to zero. Set each to a classification with a determination before certifying.`,
    });
  }

  return flags;
}
