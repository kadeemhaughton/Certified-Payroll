// Feature 6.4: explain the compliance flags in plain English and suggest a fix.
// FULLY DETERMINISTIC: a template keyed on the engine's flag codes. No model is
// used, because the suggested-fix text is compliance guidance that must be fixed,
// not reworded. The explanation echoes the engine flag's own message (so every
// figure is one the engine already produced, never invented), and the fix strings
// are ported verbatim from the prototype's aiExplain (index.html). An unknown
// future flag code falls back to a generic template and never throws, so the UI
// contract stays stable across engine changes.
import type { ValidationFlag, PayrollComputed } from '@/lib/engine';
import { formatHours } from '@/lib/money';

export const EXPLAIN_VERSION = '1.0.0';

export interface ExplainEntry {
  flag: string;
  explanation: string;
  suggested_fix: string;
}

export interface ExplainInput {
  flags: ValidationFlag[];
  computed?: PayrollComputed;
}

const NO_ACTION = 'No action needed.';
// Ported verbatim from the prototype aiExplain fix strings.
const FIX_APPRENTICE =
  'File a DAS-142 dispatch request and add apprentice hours until the ratio reaches one apprentice hour per five journeyman hours, or document the approved exemption.';
const FIX_WEEKEND =
  "Open the project's determination, confirm the Saturday or Sunday premium, and set the weekend multiplier on the affected days.";
const FIX_DEFAULT = 'Review the entry and confirm it against the determination before certifying.';

// Apprentice shortfall computed from the engine's own computed lines, never
// invented: minimum is one apprentice hour per five journeyman hours.
function apprenticeGap(computed?: PayrollComputed): { gap: number; journeyman: number } | null {
  if (!computed) return null;
  let appr = 0;
  let jour = 0;
  for (const l of computed.lines) {
    // Straight-time hours only, per 8 CCR 230.1.
    if (l.apprentice) appr += l.st;
    else jour += l.st;
  }
  return { gap: Math.max(0, jour / 5 - appr), journeyman: jour };
}

function explainOne(f: ValidationFlag, computed?: PayrollComputed): ExplainEntry {
  const base = { flag: f.code, explanation: f.message };
  const active = f.level === 'warn' || f.level === 'crit';
  switch (f.code) {
    case 'daily_overtime':
      return {
        ...base,
        suggested_fix: active ? FIX_DEFAULT : 'No action needed; California daily overtime is applied automatically.',
      };
    case 'underpayment_guard':
      return { ...base, suggested_fix: 'No action needed; the daily-overtime rule already protects this amount.' };
    case 'fringe_all_hours':
      return { ...base, suggested_fix: 'No action needed; fringe is paid at straight value on every hour.' };
    case 'apprentice_ratio': {
      if (!active) return { ...base, suggested_fix: 'No action needed; the apprentice ratio meets the minimum.' };
      const g = apprenticeGap(computed);
      const extra =
        g && g.gap > 0
          ? ` About ${formatHours(g.gap)} more apprentice hours are needed this week against ${formatHours(
              g.journeyman,
            )} journeyman hours.`
          : '';
      return { ...base, suggested_fix: FIX_APPRENTICE + extra };
    }
    case 'weekend_premium':
      return { ...base, suggested_fix: active ? FIX_WEEKEND : NO_ACTION };
    case 'weekly_overtime':
      return {
        ...base,
        suggested_fix:
          'Open the determination for this craft and confirm its overtime schedule: hours over 40 in the week, and the seventh consecutive day, may be owed at the premium the determination sets (Labor Code 1815). The engine applies the daily rule; weekly and seventh-day premiums are confirmed here against the determination.',
      };
    case 'missing_rate':
      return {
        ...base,
        suggested_fix:
          'Set each flagged line to a classification that has an in-force wage determination for this county and week, then re-validate. Certification is blocked while any line computes to zero pay.',
      };
    default:
      return { ...base, suggested_fix: active ? FIX_DEFAULT : NO_ACTION };
  }
}

export function explainFlags(input: ExplainInput): ExplainEntry[] {
  return input.flags.map((f) => explainOne(f, input.computed));
}
