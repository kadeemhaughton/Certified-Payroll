import { computePayroll, type PayrollLineInput } from '@/lib/engine';
import type { ExportContext } from '@/lib/integrations/context';
import type { QboAccountMapping } from '@/lib/integrations/qbo';

// The prototype's Cedar Creek crew, used as the known-good payroll fixture across
// the tie-out and snapshot tests. One classification name contains a comma
// ("Laborer, Group 1") on purpose, so the CSV quoting is exercised.
export const CEDAR_CREEK_LINES: PayrollLineInput[] = [
  {
    workerName: 'M. Delgado',
    classification: 'Carpenter (Journeyman)',
    base: 45,
    fringe: 30,
    days: [8, 8, 10, 8, 8, 0, 0],
    ssnLast4: '4821',
    detCode: 'C-23-31-2026-2',
    county: 'Sacramento',
  },
  {
    workerName: 'J. Okafor',
    classification: 'Inside Wireman (Electrician)',
    base: 52,
    fringe: 28,
    days: [0, 11, 8, 8, 8, 0, 0],
    ssnLast4: '7310',
    detCode: 'C-16-77-2026-2',
    county: 'Alameda',
  },
  {
    workerName: 'S. Whitfield',
    classification: 'Laborer, Group 1',
    base: 38,
    fringe: 24.5,
    days: [8, 8, 8, 8, 8, 0, 0],
    ssnLast4: '2298',
    detCode: 'C-61-X-2026-2',
    county: 'Statewide',
  },
  {
    workerName: 'R. Castellanos',
    classification: 'Cement Mason',
    base: 40,
    fringe: 28,
    days: [10, 10, 10, 10, 0, 0, 0],
    ssnLast4: '5540',
    detCode: 'C-09-12-2026-2',
    county: 'Sacramento',
  },
  {
    workerName: 'T. Nguyen',
    classification: 'Apprentice Carpenter, period 3 (70%)',
    base: 31.5,
    fringe: 30,
    days: [8, 8, 8, 0, 0, 0, 0],
    ssnLast4: '6677',
    detCode: 'C-23-31-2026-2A',
    county: 'Sacramento',
    apprentice: true,
  },
];

export const CEDAR_CREEK_CONTEXT: ExportContext = {
  contractorName: 'Harland Builders Inc.',
  pwcrNumber: '1000012345',
  projectName: 'Cedar Creek Elementary, Gym Modernization',
  dirProjectId: 'PWC-100-497213',
  awardingBody: 'Cedar Valley USD',
  county: 'Sacramento',
  weekEnding: '2026-11-29',
  payrollNumber: 14,
};

export const DEMO_QBO_MAPPING: QboAccountMapping = {
  jobWagesAccountRef: '5110',
  jobFringeAccountRef: '5120',
  wagesPayableAccountRef: '2110',
  fringePayableAccountRef: '2140',
  subCustomerRef: '58',
  classRef: '400',
};

export function cedarCreekComputed() {
  return computePayroll(CEDAR_CREEK_LINES);
}

// Minimal CSV parser that honors quoted fields (so "Laborer, Group 1" stays one
// cell). Returns a matrix of string cells.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }
  row.push(field);
  rows.push(row);
  return rows;
}
