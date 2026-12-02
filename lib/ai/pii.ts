// Data minimization (ENGINEERING_SPEC principle 5). Applied by the gateway to a
// request's input BEFORE any adapter is called, so no full SSN and no field a
// task does not need can ever reach a model, local or remote.
//
// Two rules, both enforced here:
//   1. Default-DENY top-level allowlist per task: any top-level input field not
//      on the task's allowlist is dropped.
//   2. Deep SSN masking: any SSN-shaped string, at any depth, is reduced to its
//      last four digits.
import type { AiTask } from './types';

// The only top-level input fields each task may send to a model. Everything else
// is dropped. (firmClientId and other routing values live on AiRequest, not in
// input, so they are never sent to a model regardless.)
export const TASK_ALLOWLIST: Record<AiTask, string[]> = {
  // A timesheet file to extract from: names and hours are needed; any SSN in the
  // text is masked by the deep pass below. A column-mapping template may help.
  vision_extract: ['source', 'template', 'contractorId'],
  // Free-text work description plus the county and the date to resolve a rate.
  classify: ['text', 'county', 'asOf', 'weekEnding'],
  // Public determination text and parse context; contains no worker PII.
  parse_determination: ['provider', 'source', 'ctx', 'inForce'],
  // Only the engine's validation flags are sent; worker-level figures stay local.
  explain: ['flags'],
  // The cover note is templated locally; a model, if ever enabled, sees only the
  // non-PII letter context.
  draft: ['project', 'awardingBody', 'weeks', 'enclosures', 'receivedOn', 'dueOn'],
};

// Matches a US SSN with or without separators, e.g. 123-45-6789, 123.45.6789,
// 123 45 6789, or 123456789, as a standalone token.
const SSN_RE = /\b(\d{3})[-.\s]?(\d{2})[-.\s]?(\d{4})\b/g;

// Replace any SSN-shaped run with a masked form that keeps only the last four.
export function maskSsn(value: string): string {
  return value.replace(SSN_RE, (_m, _a, _b, last4) => `XXX-XX-${last4}`);
}

// Apply SSN masking to every string at any depth, leaving structure intact.
// Exported so the ai_runs logging boundary can mask what it stores, not only
// what is sent to a model.
export function maskSsnDeep(value: unknown): unknown {
  if (typeof value === 'string') return maskSsn(value);
  if (Array.isArray(value)) return value.map(maskSsnDeep);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = maskSsnDeep(v);
    }
    return out;
  }
  return value;
}

// Produce the masked input safe to hand to an adapter: drop off-allowlist
// top-level fields, then mask every SSN-shaped string at any depth. Idempotent:
// an already-masked payload passes through unchanged.
export function maskPii(input: unknown, task: AiTask): unknown {
  const allow = TASK_ALLOWLIST[task] ?? [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    // Non-object input (e.g. a bare string) cannot be allowlisted by key; still
    // mask SSNs in it.
    return maskSsnDeep(input);
  }
  const src = input as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  for (const key of allow) {
    if (key in src) kept[key] = src[key];
  }
  return maskSsnDeep(kept);
}

// True if any SSN-shaped string appears anywhere in the value. Used by tests to
// assert no full SSN survives masking.
export function containsFullSsn(value: unknown): boolean {
  if (typeof value === 'string') {
    SSN_RE.lastIndex = 0;
    // A masked token "XXX-XX-1234" does not match SSN_RE (the first group is not
    // digits), so only a genuine 9-digit SSN returns true.
    return SSN_RE.test(value);
  }
  if (Array.isArray(value)) return value.some(containsFullSsn);
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some(containsFullSsn);
  }
  return false;
}
