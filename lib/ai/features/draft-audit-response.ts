// Feature 6.5: assemble the audit-response package and draft the cover note.
// DETERMINISTIC assembly: only payrolls with status certified or filed are
// included (a draft week is never attached and is listed in meta.missing, never
// fabricated); the cover note is a templated Labor Code 1776 letter whose body
// sentence is ported verbatim from the prototype, with the due date from
// computeDueOn (received_on + 10 calendar days, matching the SQL in migration
// 0005) and the live clock from auditClockStatus. Workers are referenced by name
// and SSN last four only. Nothing is transmitted: this returns a DRAFT; a human
// reviews and, on accept, the route calls attach_audit_response with the ai_run
// id. No model is used for the legal content; a model, if ever enabled, may only
// polish prose and must preserve every date and enclosure.
import { computeDueOn, auditClockStatus, LC1776_RESPONSE_DAYS, type AuditClockStatus } from '@/lib/compliance/audit-clock';
import type { PayrollComputed } from '@/lib/engine';

export const DRAFT_AUDIT_VERSION = '1.0.0';

export interface AuditRequestInfo {
  fromParty: string | null;
  requestText: string | null;
  receivedOn: string; // ISO YYYY-MM-DD
  dueOn?: string | null;
  status: 'open' | 'closed';
  projectName: string | null;
  awardingBody: string | null;
  clientName: string;
}

export interface CertifiedPayrollRef {
  payrollId: string;
  payrollNumber: number;
  weekEnding: string;
  status: string; // certified | filed | draft | ...
  cprPaths: string[]; // storage paths of this payroll's cpr_exports
  computed?: PayrollComputed | null;
}

export interface DraftInput {
  request: AuditRequestInfo;
  requestedWeeks: string[]; // week_ending dates requested; empty = all certified/filed provided
  payrolls: CertifiedPayrollRef[];
  asOf: string; // ISO YYYY-MM-DD
}

export type DraftDocumentKind = 'cpr' | 'fringe_backup' | 'das140' | 'das142' | 'cover';

export interface DraftDocument {
  kind: DraftDocumentKind;
  label: string;
  storagePath?: string | null;
  generated?: boolean;
  source: 'certified_payroll' | 'engine' | 'template';
}

export interface DraftResult {
  documentSet: DraftDocument[];
  coverText: string;
  meta: { missing: string[]; responseDueOn: string; clock: AuditClockStatus };
}

// certified and everything downstream of it (lcp_review, filed) carry a frozen,
// immutable CPR and must be enclosed, consistent with the weekly-post cron's
// attachable set. A draft week is never attached.
const ATTACHABLE = new Set(['certified', 'lcp_review', 'filed']);

export function assembleAuditResponse(input: DraftInput): DraftResult {
  const { request, payrolls, asOf } = input;

  // Group attachable payrolls BY WEEK into a list. A single week can hold more
  // than one certified payroll (several projects on a client-wide request, or an
  // amended run), so collapsing to one per week would silently drop records from
  // a legal response. Enclose every attachable payroll for each scoped week.
  const attachableByWeek = new Map<string, CertifiedPayrollRef[]>();
  for (const p of payrolls) {
    if (!ATTACHABLE.has(p.status)) continue;
    const arr = attachableByWeek.get(p.weekEnding) ?? [];
    arr.push(p);
    attachableByWeek.set(p.weekEnding, arr);
  }

  // Weeks in scope: those requested (de-duplicated), or every attachable week
  // when no explicit list was given.
  const scope = [
    ...new Set(input.requestedWeeks.length > 0 ? input.requestedWeeks : [...attachableByWeek.keys()]),
  ];

  const presentWeeks: string[] = [];
  const missing: string[] = [];
  const documentSet: DraftDocument[] = [];

  for (const week of scope) {
    const weekPayrolls = attachableByWeek.get(week) ?? [];
    if (weekPayrolls.length === 0) {
      missing.push(week);
      continue;
    }
    presentWeeks.push(week);
    for (const p of weekPayrolls) {
      if (p.cprPaths.length > 0) {
        for (const path of p.cprPaths) {
          documentSet.push({
            kind: 'cpr',
            label: `Certified payroll ${p.payrollNumber}, week ending ${week}`,
            storagePath: path,
            source: 'certified_payroll',
          });
        }
      } else {
        // Certified but no export on file yet: it can be generated from the
        // frozen snapshot. Flagged so a human knows it is to be produced.
        documentSet.push({
          kind: 'cpr',
          label: `Certified payroll ${p.payrollNumber}, week ending ${week} (to be generated)`,
          storagePath: null,
          generated: true,
          source: 'certified_payroll',
        });
      }
    }
  }

  const anyPresent = presentWeeks.length > 0;
  if (anyPresent) {
    documentSet.push({
      kind: 'fringe_backup',
      label: 'Fringe benefit backup (annualized credit, Labor Code 1773.1)',
      generated: true,
      source: 'engine',
    });
    documentSet.push({ kind: 'das140', label: 'DAS-140 apprenticeship records', generated: false, source: 'template' });
    documentSet.push({ kind: 'das142', label: 'DAS-142 apprenticeship records', generated: false, source: 'template' });
  }

  const responseDueOn = request.dueOn ?? computeDueOn(request.receivedOn);
  const clock = auditClockStatus(responseDueOn, asOf, request.status === 'closed');

  const coverText = buildCover(request, presentWeeks, documentSet, responseDueOn);

  // The cover letter is itself an enclosure/document in the set.
  documentSet.unshift({
    kind: 'cover',
    label: 'Labor Code 1776 response cover letter',
    generated: true,
    source: 'template',
  });

  return { documentSet, coverText, meta: { missing, responseDueOn, clock } };
}

function buildCover(
  request: AuditRequestInfo,
  presentWeeks: string[],
  documents: DraftDocument[],
  responseDueOn: string,
): string {
  const subject = request.projectName ?? request.clientName;
  const enclosures = documents.filter((d) => d.kind !== 'cover').map((d) => d.label);
  const weeksLine = presentWeeks.length
    ? `Weeks covered: ${presentWeeks.join(', ')}.`
    : 'No certified payroll weeks are available to enclose yet.';
  const header = [
    request.fromParty ? `To: ${request.fromParty}` : null,
    request.projectName ? `Re: Certified payroll records for ${request.projectName}` : 'Re: Certified payroll records request',
    `Received ${request.receivedOn}; response due ${responseDueOn} (within ${LC1776_RESPONSE_DAYS} days under Labor Code 1776).`,
  ]
    .filter(Boolean)
    .join('\n');

  // The following body sentence is ported verbatim from the prototype aiAuditDraft.
  const body =
    `Please find enclosed the certified payroll records responsive to your request for ${subject}. ` +
    'Each report is certified under Labor Code 1776 and reflects prevailing wage, daily overtime, and fringe paid for the classifications of work performed. ' +
    'Supporting fringe and apprenticeship documentation is attached. ' +
    'Please advise if any further detail is required.';

  const enclosureLine = enclosures.length ? `Enclosures: ${enclosures.join('; ')}.` : '';

  return [header, '', body, '', weeksLine, enclosureLine].filter((s) => s !== '').join('\n');
}
