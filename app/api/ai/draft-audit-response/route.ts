import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import {
  assembleAuditResponse,
  DRAFT_AUDIT_VERSION,
  type AuditRequestInfo,
  type CertifiedPayrollRef,
} from '@/lib/ai/features/draft-audit-response';
import { logFeatureRun } from '@/lib/ai/log';
import type { PayrollComputed } from '@/lib/engine';

export const runtime = 'nodejs';

// Feature 6.5: assemble the audit-response package and draft the Labor Code 1776
// cover note as a DRAFT. Deterministic: only certified/filed payrolls are
// included (a draft week is listed as missing, never attached), the cover's legal
// text and dates are templated, and nothing is transmitted. On human accept the
// client calls the existing attach-response route with this aiRunId, which is the
// single writer of response_path and records the acceptance.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as { auditRequestId?: string; requestedWeeks?: string[] };
  if (!body.auditRequestId) return NextResponse.json({ error: 'auditRequestId is required' }, { status: 400 });

  const { data: ar } = await supabase
    .from('audit_requests')
    .select('*')
    .eq('id', body.auditRequestId)
    .maybeSingle();
  if (!ar) return NextResponse.json({ error: 'audit request not found or not accessible' }, { status: 404 });

  const today = new Date().toISOString().slice(0, 10);

  const { data: client } = await supabase.from('firm_clients').select('name').eq('id', ar.firm_client_id).maybeSingle();
  let projectName: string | null = null;
  let awardingBody: string | null = null;
  let projectIds: string[] = [];
  if (ar.project_id) {
    const { data: proj } = await supabase
      .from('projects')
      .select('id, name, awarding_body')
      .eq('id', ar.project_id)
      .maybeSingle();
    if (proj) {
      projectName = proj.name;
      awardingBody = proj.awarding_body;
      projectIds = [proj.id];
    }
  } else {
    const { data: projs } = await supabase.from('projects').select('id').eq('firm_client_id', ar.firm_client_id);
    projectIds = (projs ?? []).map((p) => p.id);
  }

  const { data: prs } = projectIds.length
    ? await supabase
        .from('payrolls')
        .select('id, payroll_number, week_ending, status, computed_json')
        .in('project_id', projectIds)
    : { data: [] as { id: string; payroll_number: number; week_ending: string; status: string; computed_json: unknown }[] };
  const payrollRows = prs ?? [];
  const payrollIds = payrollRows.map((p) => p.id);

  const { data: cprs } = payrollIds.length
    ? await supabase.from('cpr_exports').select('payroll_id, storage_path').in('payroll_id', payrollIds)
    : { data: [] as { payroll_id: string; storage_path: string | null }[] };
  const pathsByPayroll = new Map<string, string[]>();
  for (const c of cprs ?? []) {
    if (!c.storage_path) continue;
    const arr = pathsByPayroll.get(c.payroll_id) ?? [];
    arr.push(c.storage_path);
    pathsByPayroll.set(c.payroll_id, arr);
  }

  const payrolls: CertifiedPayrollRef[] = payrollRows.map((p) => ({
    payrollId: p.id,
    payrollNumber: p.payroll_number,
    weekEnding: p.week_ending,
    status: p.status,
    cprPaths: pathsByPayroll.get(p.id) ?? [],
    computed: (p.computed_json as unknown as PayrollComputed) ?? null,
  }));

  const request: AuditRequestInfo = {
    fromParty: ar.from_party,
    requestText: ar.request_text,
    receivedOn: ar.received_on ?? today,
    dueOn: ar.due_on,
    status: ar.status,
    projectName,
    awardingBody,
    clientName: client?.name ?? 'the contractor',
  };

  const draft = assembleAuditResponse({
    request,
    requestedWeeks: Array.isArray(body.requestedWeeks) ? body.requestedWeeks : [],
    payrolls,
    asOf: today,
  });

  const aiRunId = await logFeatureRun(supabase, {
    feature: 'draft_audit_response',
    firmClientId: ar.firm_client_id,
    inputRef: `audit_request:${body.auditRequestId}`,
    provider: 'deterministic',
    model: `deterministic@draft-${DRAFT_AUDIT_VERSION}`,
    usedModel: false,
    output: draft,
  });

  return NextResponse.json({ draft, aiRunId, provider: 'deterministic', usedModel: false });
}
