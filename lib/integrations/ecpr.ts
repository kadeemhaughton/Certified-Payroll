// DIR eCPR XML, schema version 2 (v1 retires Jan 13, 2027). The shape follows
// the prototype's buildEcprXml. The tie-out contract: the sum of GrossWages
// across employees equals the CPR total gross.
import type { PayrollComputed } from '@/lib/engine';
import type { ExportContext } from '@/lib/integrations/context';
import { centsToAmountString, formatHours } from '@/lib/money';

function xmlEsc(value: unknown): string {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function buildEcprXml(ctx: ExportContext, computed: PayrollComputed): string {
  let employees = '';
  for (const l of computed.lines) {
    employees +=
      '    <Employee>\n' +
      '      <Name>' + xmlEsc(l.workerName) + '</Name>\n' +
      '      <SSNLast4>' + xmlEsc(l.ssnLast4) + '</SSNLast4>\n' +
      '      <WorkClassification>' + xmlEsc(l.classification) + '</WorkClassification>\n' +
      '      <StraightHours>' + formatHours(l.st) + '</StraightHours>\n' +
      '      <OvertimeHours>' + formatHours(l.ot) + '</OvertimeHours>\n' +
      '      <DoubleTimeHours>' + formatHours(l.dt) + '</DoubleTimeHours>\n' +
      '      <BaseRate>' + centsToAmountString(l.baseRateCents) + '</BaseRate>\n' +
      '      <FringeRate>' + centsToAmountString(l.fringeRateCents) + '</FringeRate>\n' +
      '      <GrossWages>' + centsToAmountString(l.grossCents) + '</GrossWages>\n' +
      '    </Employee>\n';
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<eCPR schemaVersion="2.0">\n' +
    '  <Payroll>\n' +
    '    <Contractor>' + xmlEsc(ctx.contractorName) + '</Contractor>\n' +
    '    <PWCRegistration>' + xmlEsc(ctx.pwcrNumber) + '</PWCRegistration>\n' +
    '    <DIRProjectID>' + xmlEsc(ctx.dirProjectId) + '</DIRProjectID>\n' +
    '    <AwardingBody>' + xmlEsc(ctx.awardingBody) + '</AwardingBody>\n' +
    '    <County>' + xmlEsc(ctx.county) + '</County>\n' +
    '    <WeekEnding>' + xmlEsc(ctx.weekEnding) + '</WeekEnding>\n' +
    '    <PayrollNumber>' + ctx.payrollNumber + '</PayrollNumber>\n' +
    '  </Payroll>\n' +
    '  <Employees>\n' +
    employees +
    '  </Employees>\n' +
    '</eCPR>'
  );
}
