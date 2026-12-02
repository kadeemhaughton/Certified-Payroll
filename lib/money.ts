// All currency in this system is handled as integer cents and computed with
// decimal.js. Raw JS floats are never used for money. Rounding is half-up to the
// cent, applied at the line level, after which lines are summed. That is the
// guarantee behind the tie-out invariants: summing rounded line amounts equals
// the reported total with zero penny drift.
import Decimal from 'decimal.js';

export const HALF_UP = Decimal.ROUND_HALF_UP;

// Round a dollar value to an integer number of cents, half-up.
export function roundToCents(dollars: Decimal.Value): number {
  return new Decimal(dollars).times(100).toDecimalPlaces(0, HALF_UP).toNumber();
}

// Convert a decimal dollar string or number to integer cents (exact, half-up).
export const dollarsToCents = roundToCents;

// Plain two-decimal amount string, e.g. 319500 -> "3195.00". Used by exports
// (CSV, XML) and anywhere a bare numeric string is required.
export function centsToAmountString(cents: number): string {
  return new Decimal(cents).div(100).toFixed(2);
}

// Localized currency string for the UI, e.g. 319500 -> "$3,195.00".
export function formatUSD(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    new Decimal(cents).div(100).toNumber(),
  );
}

// Hours formatter matching the prototype's fmtH: at most two decimals, trimmed.
export function formatHours(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}
