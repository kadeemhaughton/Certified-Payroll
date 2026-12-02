// LCPtracker upload layout. The field set follows the prototype's buildLcpCsv.
// Final column names should be confirmed against the template's Instructions tab
// or a Direct Payroll Interface mapping; the layout here is the tie-out contract:
// the ST, OT, DT hour columns and the gross column sum to the CPR footer totals.
import type { PayrollComputed } from '@/lib/engine';
import type { ExportContext } from '@/lib/integrations/context';
import { centsToAmountString, formatHours } from '@/lib/money';

export const LCPTRACKER_COLUMNS = [
  'ProjectName',
  'DIRProjectID',
  'ContractorName',
  'PWCR',
  'WeekEnding',
  'EmployeeName',
  'SSNLast4',
  'WorkClassification',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
  'TotalHours',
  'STHours',
  'OTHours',
  'DTHours',
  'BaseRate',
  'OTRate',
  'DTRate',
  'FringeRate',
  'GrossPay',
] as const;

function csvCell(value: unknown): string {
  const s = String(value);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function buildLcpCsv(ctx: ExportContext, computed: PayrollComputed): string {
  const rows: string[] = [LCPTRACKER_COLUMNS.join(',')];
  for (const l of computed.lines) {
    const days = [0, 1, 2, 3, 4, 5, 6].map((d) => formatHours(l.days[d] ?? 0));
    rows.push(
      [
        csvCell(ctx.projectName),
        csvCell(ctx.dirProjectId),
        csvCell(ctx.contractorName),
        csvCell(ctx.pwcrNumber),
        ctx.weekEnding,
        csvCell(l.workerName),
        l.ssnLast4,
        csvCell(l.classification),
        ...days,
        formatHours(l.hours),
        formatHours(l.st),
        formatHours(l.ot),
        formatHours(l.dt),
        centsToAmountString(l.baseRateCents),
        centsToAmountString(l.otRateCents),
        centsToAmountString(l.dtRateCents),
        centsToAmountString(l.fringeRateCents),
        centsToAmountString(l.grossCents),
      ].join(','),
    );
  }
  return rows.join('\n');
}
