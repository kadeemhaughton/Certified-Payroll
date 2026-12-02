// Header context shared by every export. These are descriptive fields only; all
// money and hours come from the engine's PayrollComputed snapshot, never from
// here, so no export can recompute or disagree with the certified figures.
export interface ExportContext {
  contractorName: string;
  pwcrNumber: string;
  projectName: string;
  dirProjectId: string;
  awardingBody: string;
  county: string;
  weekEnding: string; // YYYY-MM-DD
  payrollNumber: number;
}
