import { NextResponse } from 'next/server';
import { checkCronSecret } from '@/lib/api/cron-auth';
import { createSupabaseServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { claimAndPost, mappingFromRow } from '@/lib/integrations/qbo-post';
import type { PayrollComputed } from '@/lib/engine';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Vercel Cron: post certified-but-unposted payrolls for clients with a live
// connection and a mapping. The unique(payroll_id) claim makes overlapping runs
// and manual posts safe.
export async function GET(req: Request) {
  if (!checkCronSecret(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!hasServiceRole()) return NextResponse.json({ error: 'service role not configured' }, { status: 503 });

  const svc = createSupabaseServiceClient();
  const env = process.env.INTUIT_ENV === 'production' ? 'production' : 'sandbox';
  const summary = { attempted: 0, posted: 0, skipped: 0, errors: [] as string[] };

  const { data: payrolls } = await svc
    .from('payrolls')
    .select('id, payroll_number, week_ending, project_id, computed_json, status')
    .in('status', ['certified', 'lcp_review', 'filed'])
    .not('computed_json', 'is', null);
  const { data: postedRows } = await svc.from('qbo_journal_posts').select('payroll_id').eq('status', 'posted');
  const alreadyPosted = new Set((postedRows ?? []).map((r) => r.payroll_id));

  for (const p of payrolls ?? []) {
    if (alreadyPosted.has(p.id)) continue;
    const { data: project } = await svc.from('projects').select('firm_client_id').eq('id', p.project_id).maybeSingle();
    if (!project) {
      summary.skipped += 1;
      continue;
    }
    const { data: conn } = await svc.from('qbo_connections').select('*').eq('firm_client_id', project.firm_client_id).maybeSingle();
    if (!conn || conn.env !== env || !conn.realm_id || !conn.access_token_enc) {
      summary.skipped += 1;
      continue;
    }
    const { data: maps } = await svc.from('qbo_account_mappings').select('*').eq('firm_client_id', project.firm_client_id);
    const row = (maps ?? []).find((m) => m.project_id === p.project_id) ?? (maps ?? []).find((m) => m.project_id === null);
    if (!row) {
      summary.skipped += 1;
      continue;
    }

    summary.attempted += 1;
    const outcome = await claimAndPost(
      svc,
      {
        firmClientId: project.firm_client_id,
        payrollId: p.id,
        payrollNumber: p.payroll_number,
        weekEnding: p.week_ending,
        computed: p.computed_json as unknown as PayrollComputed,
        mapping: mappingFromRow(row),
        connection: conn,
      },
      false,
    );
    if (outcome.kind === 'posted') {
      summary.posted += 1;
      await svc.from('audit_log').insert({
        action: 'qbo_post',
        entity: 'payroll',
        entity_id: p.id,
        firm_client_id: project.firm_client_id,
        after_json: { qboEntryId: outcome.qboEntryId ?? null, docNumber: outcome.docNumber, reconciled: outcome.reconciled, via: 'weekly_cron' },
      });
    } else if (outcome.kind === 'error') {
      summary.errors.push(`payroll ${p.payroll_number}: ${outcome.message}`);
    } else {
      summary.skipped += 1;
    }
  }

  return NextResponse.json({ ok: true, summary });
}
