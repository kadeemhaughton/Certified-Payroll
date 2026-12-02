import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { requireRole } from '@/lib/auth/guards';
import { loadPayrollContext, resolveComputed } from '@/lib/db/queries';
import {
  buildJournalEntry,
  journalEntryTotalsCents,
  qboDocNumber,
  type QboAccountMapping,
} from '@/lib/integrations/qbo';
import { claimAndPost, mappingFromRow } from '@/lib/integrations/qbo-post';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/database.types';

export const runtime = 'nodejs';

async function resolveMapping(
  supabase: SupabaseClient<Database>,
  firmClientId: string,
  projectId: string,
): Promise<QboAccountMapping | null> {
  const { data } = await supabase.from('qbo_account_mappings').select('*').eq('firm_client_id', firmClientId);
  const rows = data ?? [];
  const row = rows.find((r) => r.project_id === projectId) ?? rows.find((r) => r.project_id === null);
  return row ? mappingFromRow(row) : null;
}

// Post the weekly job-costed journal entry from the certified snapshot. Gated to
// onshore_approver/admin (a financial write). Idempotent and env-matched.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireRole(supabase, ['onshore_approver', 'admin']);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as { payrollId?: string; dryRun?: boolean };
  if (!body.payrollId) return NextResponse.json({ error: 'payrollId is required' }, { status: 400 });

  const ctx = await loadPayrollContext(supabase, body.payrollId);
  if (!ctx) return NextResponse.json({ error: 'payroll not found or not accessible' }, { status: 404 });
  const { computed, source } = resolveComputed(ctx);
  const mapping = await resolveMapping(supabase, ctx.firmClientId, ctx.payroll.project_id);

  if (body.dryRun) {
    const previewMapping: QboAccountMapping = mapping ?? {
      jobWagesAccountRef: '5110',
      jobFringeAccountRef: '5120',
      wagesPayableAccountRef: '2110',
      fringePayableAccountRef: '2140',
      subCustomerRef: 'project',
      classRef: 'public-works',
    };
    const je = buildJournalEntry(computed, previewMapping, { docNumber: qboDocNumber(ctx.payroll.id, ctx.payroll.payroll_number) });
    const totals = journalEntryTotalsCents(je);
    return NextResponse.json({
      dryRun: true,
      balanced: totals.debitCents === totals.creditCents,
      totals,
      journalEntry: je,
      hasMapping: Boolean(mapping),
      source,
    });
  }

  // Real post: certified snapshot only, so the GL can never disagree with the CPR.
  if (source !== 'snapshot') {
    return NextResponse.json({ error: 'only a certified payroll can be posted to QuickBooks' }, { status: 409 });
  }
  if (!mapping) {
    return NextResponse.json({ error: 'no QuickBooks account mapping for this client or project' }, { status: 400 });
  }

  const { data: conn } = await supabase
    .from('qbo_connections')
    .select('*')
    .eq('firm_client_id', ctx.firmClientId)
    .maybeSingle();
  if (!conn || !conn.realm_id || !conn.access_token_enc) {
    return NextResponse.json({ error: 'QuickBooks is not connected for this client' }, { status: 400 });
  }
  const env = process.env.INTUIT_ENV === 'production' ? 'production' : 'sandbox';
  if (conn.env !== env) {
    return NextResponse.json(
      { error: `the stored connection is ${conn.env} but INTUIT_ENV is ${env}; reconnect in ${env}` },
      { status: 409 },
    );
  }
  if (!hasServiceRole()) {
    return NextResponse.json({ error: 'service role not configured' }, { status: 503 });
  }

  const svc = createSupabaseServiceClient();
  const outcome = await claimAndPost(
    svc,
    {
      firmClientId: ctx.firmClientId,
      payrollId: ctx.payroll.id,
      payrollNumber: ctx.payroll.payroll_number,
      weekEnding: ctx.payroll.week_ending,
      computed,
      mapping,
      connection: conn,
    },
    false,
  );

  switch (outcome.kind) {
    case 'posted':
      await supabase.rpc('log_compliance_event', {
        p_action: 'qbo_post',
        p_entity: 'payroll',
        p_entity_id: ctx.payroll.id,
        p_firm_client_id: ctx.firmClientId,
        p_after: {
          qboEntryId: outcome.qboEntryId ?? null,
          docNumber: outcome.docNumber,
          grossCents: computed.totals.grossCents,
          reconciled: outcome.reconciled,
        },
      });
      return NextResponse.json({
        posted: true,
        qboEntryId: outcome.qboEntryId,
        docNumber: outcome.docNumber,
        reconciled: outcome.reconciled,
        totals: outcome.totals,
      });
    case 'already_posted':
      return NextResponse.json({ posted: true, alreadyPosted: true, qboEntryId: outcome.qboEntryId, docNumber: outcome.docNumber });
    case 'in_progress':
      return NextResponse.json({ error: 'a post for this payroll is already in progress' }, { status: 409 });
    case 'needs_reauth':
      return NextResponse.json({ error: 'QuickBooks reconnection required' }, { status: 409 });
    default:
      return NextResponse.json({ error: outcome.kind === 'error' ? outcome.message : 'post failed' }, { status: 502 });
  }
}
