import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { loadPayrollContext, resolveComputed } from '@/lib/db/queries';
import {
  buildJournalEntry,
  postJournalEntry,
  refreshAccessToken,
  journalEntryTotalsCents,
  type QboAccountMapping,
} from '@/lib/integrations/qbo';
import { encryptSecret, decryptSecret } from '@/lib/crypto';

export const runtime = 'nodejs';

// Post the weekly job-costed journal entry. The entry is built from the engine
// snapshot (frozen for a certified payroll). With no connection or dryRun, it
// returns the balanced entry for inspection rather than posting.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'not authenticated' }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    payrollId?: string;
    mapping?: QboAccountMapping;
    dryRun?: boolean;
  };
  if (!body.payrollId) return NextResponse.json({ error: 'payrollId is required' }, { status: 400 });
  if (!body.mapping) {
    return NextResponse.json(
      { error: 'account mapping is required (QBO account, sub-customer, and class refs)' },
      { status: 400 },
    );
  }

  const ctx = await loadPayrollContext(supabase, body.payrollId);
  if (!ctx) return NextResponse.json({ error: 'payroll not found or not accessible' }, { status: 404 });

  const { computed } = resolveComputed(ctx);
  const je = buildJournalEntry(computed, body.mapping, {
    docNumber: `PR-${ctx.payroll.payroll_number}`,
    privateNote: `Plumbline certified payroll ${ctx.payroll.payroll_number}, week ending ${ctx.payroll.week_ending}`,
  });
  const totals = journalEntryTotalsCents(je);

  const { data: conn } = await supabase
    .from('qbo_connections')
    .select('*')
    .eq('firm_client_id', ctx.firmClientId)
    .maybeSingle();

  const connected = conn && conn.realm_id && conn.access_token_enc && conn.refresh_token_enc;
  if (body.dryRun || !connected) {
    return NextResponse.json({
      dryRun: true,
      balanced: totals.debitCents === totals.creditCents,
      totals,
      journalEntry: je,
      note: connected
        ? 'Connection present. Send dryRun=false to post to QuickBooks.'
        : 'No QuickBooks connection for this client; returning the balanced entry for inspection.',
    });
  }

  try {
    let accessToken = decryptSecret(conn!.access_token_enc!);
    const expiresAt = conn!.expires_at ? new Date(conn!.expires_at).getTime() : 0;
    if (expiresAt < Date.now() + 60_000) {
      const refreshed = await refreshAccessToken(decryptSecret(conn!.refresh_token_enc!));
      accessToken = refreshed.access_token;
      await supabase
        .from('qbo_connections')
        .update({
          access_token_enc: encryptSecret(refreshed.access_token),
          refresh_token_enc: encryptSecret(refreshed.refresh_token),
          expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('firm_client_id', ctx.firmClientId);
    }

    const posted = await postJournalEntry({ realmId: conn!.realm_id!, accessToken, payload: je });
    await supabase.rpc('log_compliance_event', {
      p_action: 'qbo_post',
      p_entity: 'payroll',
      p_entity_id: ctx.payroll.id,
      p_firm_client_id: ctx.firmClientId,
      p_after: { grossCents: computed.totals.grossCents, totals },
    });
    return NextResponse.json({ posted, journalEntry: je, totals });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, journalEntry: je }, { status: 502 });
  }
}
