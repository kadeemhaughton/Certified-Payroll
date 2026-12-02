// Federal WH-347 (Davis-Bacon) export. Phase 1 produces a per-worker CSV summary
// derived from the engine snapshot, with gross amount earned tying out to the CPR
// total. The full two-line-per-worker WH-347 layout (separate straight and
// overtime rows, deductions, net wages) is a Phase 2 refinement; the gross figure
// here is already the engine's certified number.
import type { PayrollComputed } from '@/lib/engine';
import type { ExportContext } from '@/lib/integrations/context';
import { centsToAmountString, formatHours } from '@/lib/money';

export const WH347_COLUMNS = [
  'Name',
  'SSNLast4',
  'WorkClassification',
  'STHours',
  'OTHours',
  'DTHours',
  'TotalHours',
  'BaseRate',
  'FringeRate',
  'GrossAmountEarned',
] as const;

function csvCell(value: unknown): string {
  const s = String(value);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function buildWh347Csv(ctx: ExportContext, computed: PayrollComputed): string {
  const rows: string[] = [
    `# WH-347 Statement of Compliance,Contractor,${csvCell(ctx.contractorName)},Project,${csvCell(
      ctx.projectName,
    )},WeekEnding,${ctx.weekEnding},PayrollNumber,${ctx.payrollNumber}`,
    WH347_COLUMNS.join(','),
  ];
  for (const l of computed.lines) {
    rows.push(
      [
        csvCell(l.workerName),
        l.ssnLast4,
        csvCell(l.classification),
        formatHours(l.st),
        formatHours(l.ot),
        formatHours(l.dt),
        formatHours(l.hours),
        centsToAmountString(l.baseRateCents),
        centsToAmountString(l.fringeRateCents),
        centsToAmountString(l.grossCents),
      ].join(','),
    );
  }
  return rows.join('\n');
}
