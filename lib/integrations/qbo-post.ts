// Idempotent QuickBooks posting shared by the manual route and the weekly cron.
// The one-JE-per-payroll guarantee is qbo_journal_posts.unique(payroll_id)
// (claim-then-post) plus a stable Request-Id and a DocNumber reconciliation query.
// The money (buildJournalEntry) is never changed; this is all around the post.
// All DB writes here use the service-role client (the claim table has no
// authenticated write policy and tokens must be decrypted server-side); the
// caller is responsible for the audit_log entry so the acting actor is correct.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/database.types';
import type { PayrollComputed } from '@/lib/engine';
import { encryptSecret, decryptSecret } from '@/lib/crypto';
import {
  buildJournalEntry,
  journalEntryTotalsCents,
  postJournalEntry,
  queryJournalEntryByDocNumber,
  refreshAccessToken,
  qboDocNumber,
  qboRequestId,
  QboApiError,
  type QboAccountMapping,
  type QboJournalEntryPayload,
} from '@/lib/integrations/qbo';

type Svc = SupabaseClient<Database>;
type Connection = Database['public']['Tables']['qbo_connections']['Row'];

export interface QboPostContext {
  firmClientId: string;
  payrollId: string;
  payrollNumber: number;
  weekEnding: string;
  computed: PayrollComputed;
  mapping: QboAccountMapping;
  connection: Connection;
}

interface Totals {
  debitCents: number;
  creditCents: number;
}

export type QboPostOutcome =
  | { kind: 'dry_run'; balanced: boolean; totals: Totals; journalEntry: QboJournalEntryPayload }
  | { kind: 'already_posted'; qboEntryId: string | null; docNumber: string }
  | { kind: 'in_progress' }
  | { kind: 'needs_reauth' }
  | { kind: 'posted'; qboEntryId: string | undefined; docNumber: string; reconciled: boolean; totals: Totals }
  | { kind: 'error'; message: string };

export function buildJournalForContext(ctx: QboPostContext): QboJournalEntryPayload {
  return buildJournalEntry(ctx.computed, ctx.mapping, {
    docNumber: qboDocNumber(ctx.payrollId, ctx.payrollNumber),
    privateNote: `Plumbline certified payroll ${ctx.payrollNumber}, week ending ${ctx.weekEnding}`,
  });
}

async function ensureAccessToken(
  svc: Svc,
  connection: Connection,
): Promise<{ accessToken: string } | { reauth: true }> {
  if (!connection.refresh_token_enc) return { reauth: true };
  let accessToken = connection.access_token_enc ? decryptSecret(connection.access_token_enc) : '';
  const expiresAt = connection.expires_at ? new Date(connection.expires_at).getTime() : 0;
  if (!accessToken || expiresAt < Date.now() + 60_000) {
    try {
      const refreshed = await refreshAccessToken(decryptSecret(connection.refresh_token_enc));
      accessToken = refreshed.access_token;
      await svc
        .from('qbo_connections')
        .update({
          access_token_enc: encryptSecret(refreshed.access_token),
          refresh_token_enc: encryptSecret(refreshed.refresh_token),
          expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
          refresh_expires_at: refreshed.x_refresh_token_expires_in
            ? new Date(Date.now() + refreshed.x_refresh_token_expires_in * 1000).toISOString()
            : connection.refresh_expires_at,
          needs_reauth: false,
          updated_at: new Date().toISOString(),
        })
        .eq('firm_client_id', connection.firm_client_id);
    } catch {
      await svc
        .from('qbo_connections')
        .update({ needs_reauth: true, updated_at: new Date().toISOString() })
        .eq('firm_client_id', connection.firm_client_id);
      return { reauth: true };
    }
  }
  return { accessToken };
}

export async function claimAndPost(svc: Svc, ctx: QboPostContext, dryRun: boolean): Promise<QboPostOutcome> {
  const je = buildJournalForContext(ctx);
  const totals = journalEntryTotalsCents(je);
  const docNumber = qboDocNumber(ctx.payrollId, ctx.payrollNumber);
  const requestId = qboRequestId(ctx.payrollId);
  const grossCents = ctx.computed.totals.grossCents;

  if (dryRun) {
    return { kind: 'dry_run', balanced: totals.debitCents === totals.creditCents, totals, journalEntry: je };
  }

  const realmId = ctx.connection.realm_id;
  if (!realmId) return { kind: 'error', message: 'the QuickBooks connection has no realm' };

  // Claim: unique(payroll_id) is the hard anti-double-post guarantee.
  const existing = (await svc.from('qbo_journal_posts').select('*').eq('payroll_id', ctx.payrollId).maybeSingle()).data;
  if (existing?.status === 'posted') {
    return { kind: 'already_posted', qboEntryId: existing.qbo_entry_id, docNumber };
  }
  if (existing?.status === 'pending') {
    // A fresh pending row means another request is mid-flight. A stale one is a
    // crashed/timed-out attempt; take it over (the row already exists, and the
    // DocNumber reconciliation below adopts the entry if it did post).
    const STALE_MS = 10 * 60 * 1000;
    const ageMs = Date.now() - new Date(existing.created_at).getTime();
    if (ageMs < STALE_MS) return { kind: 'in_progress' };
  }
  if (!existing) {
    const ins = await svc
      .from('qbo_journal_posts')
      .insert({ payroll_id: ctx.payrollId, firm_client_id: ctx.firmClientId, realm_id: realmId, doc_number: docNumber, request_id: requestId, status: 'pending' })
      .select('id')
      .single();
    if (ins.error) {
      // Lost the race; re-read.
      const reread = (await svc.from('qbo_journal_posts').select('*').eq('payroll_id', ctx.payrollId).maybeSingle()).data;
      if (reread?.status === 'posted') return { kind: 'already_posted', qboEntryId: reread.qbo_entry_id, docNumber };
      return { kind: 'in_progress' };
    }
  } else if (existing.status === 'failed') {
    await svc.from('qbo_journal_posts').update({ status: 'pending', last_error: null }).eq('payroll_id', ctx.payrollId);
  }

  const token = await ensureAccessToken(svc, ctx.connection);
  if ('reauth' in token) {
    await svc.from('qbo_journal_posts').update({ status: 'failed', last_error: 'reconnect required' }).eq('payroll_id', ctx.payrollId);
    return { kind: 'needs_reauth' };
  }
  let accessToken = token.accessToken;
  const env: 'sandbox' | 'production' = ctx.connection.env === 'production' ? 'production' : 'sandbox';

  // Cold-start reconciliation: adopt an entry already posted under this DocNumber.
  try {
    const found = await queryJournalEntryByDocNumber({ realmId, accessToken, docNumber, env });
    if (found) {
      await svc
        .from('qbo_journal_posts')
        .update({ status: 'posted', qbo_entry_id: found.id, qbo_sync_token: found.syncToken, posted_gross_cents: grossCents, posted_at: new Date().toISOString() })
        .eq('payroll_id', ctx.payrollId);
      return { kind: 'posted', qboEntryId: found.id, docNumber, reconciled: true, totals };
    }
  } catch {
    // reconciliation is best-effort
  }

  try {
    let result;
    try {
      result = await postJournalEntry({ realmId, accessToken, payload: je, env, requestId });
    } catch (e) {
      if (e instanceof QboApiError && e.status === 401 && ctx.connection.refresh_token_enc) {
        const refreshed = await refreshAccessToken(decryptSecret(ctx.connection.refresh_token_enc));
        accessToken = refreshed.access_token;
        await svc
          .from('qbo_connections')
          .update({
            access_token_enc: encryptSecret(refreshed.access_token),
            refresh_token_enc: encryptSecret(refreshed.refresh_token),
            expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
            needs_reauth: false,
            updated_at: new Date().toISOString(),
          })
          .eq('firm_client_id', ctx.connection.firm_client_id);
        result = await postJournalEntry({ realmId, accessToken, payload: je, env, requestId });
      } else {
        throw e;
      }
    }
    await svc
      .from('qbo_journal_posts')
      .update({ status: 'posted', qbo_entry_id: result.id ?? null, qbo_sync_token: result.syncToken ?? null, posted_gross_cents: grossCents, posted_at: new Date().toISOString() })
      .eq('payroll_id', ctx.payrollId);
    return { kind: 'posted', qboEntryId: result.id, docNumber, reconciled: false, totals };
  } catch (e) {
    const message = e instanceof Error ? e.message : 'post failed';
    await svc.from('qbo_journal_posts').update({ status: 'failed', last_error: message }).eq('payroll_id', ctx.payrollId);
    return { kind: 'error', message };
  }
}

// Resolve the project-specific mapping, falling back to the client default.
export function mappingFromRow(
  row: Database['public']['Tables']['qbo_account_mappings']['Row'],
): QboAccountMapping {
  return {
    jobWagesAccountRef: row.job_wages_account_ref,
    jobFringeAccountRef: row.job_fringe_account_ref,
    wagesPayableAccountRef: row.wages_payable_account_ref,
    fringePayableAccountRef: row.fringe_payable_account_ref,
    subCustomerRef: row.sub_customer_ref,
    classRef: row.class_ref,
  };
}
