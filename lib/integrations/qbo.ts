// QuickBooks Online. The journal-entry builder is pure and derives entirely from
// the engine snapshot, so the posted entry can never disagree with the certified
// CPR. OAuth and the post call are hand-rolled over fetch (no third-party deps).
import Decimal from 'decimal.js';
import { centsToDollarsNumber } from '@/lib/money';
import type { PayrollComputed } from '@/lib/engine';

// --- Journal entry builder (pure, unit-tested) ---------------------------

export interface QboAccountMapping {
  jobWagesAccountRef: string; // e.g. 5110 Job labor, wages
  jobFringeAccountRef: string; // e.g. 5120 Job labor, fringe
  wagesPayableAccountRef: string; // e.g. 2110 Payroll liabilities
  fringePayableAccountRef: string; // e.g. 2140 Fringe benefits payable
  subCustomerRef: string; // the project sub-customer
  classRef: string; // the Public Works class
}

export interface QboJournalLine {
  DetailType: 'JournalEntryLineDetail';
  Amount: number;
  Description?: string;
  JournalEntryLineDetail: {
    PostingType: 'Debit' | 'Credit';
    AccountRef: { value: string };
    Entity: { Type: 'Customer'; EntityRef: { value: string } };
    ClassRef: { value: string };
  };
}

export interface QboJournalEntryPayload {
  DocNumber?: string;
  PrivateNote?: string;
  Line: QboJournalLine[];
}

export interface BuildJournalEntryOptions {
  docNumber?: string;
  privateNote?: string;
}

function jobLine(
  amountCents: number,
  postingType: 'Debit' | 'Credit',
  accountRef: string,
  description: string,
  map: QboAccountMapping,
): QboJournalLine {
  return {
    DetailType: 'JournalEntryLineDetail',
    Amount: centsToDollarsNumber(amountCents),
    Description: description,
    JournalEntryLineDetail: {
      PostingType: postingType,
      AccountRef: { value: accountRef },
      Entity: { Type: 'Customer', EntityRef: { value: map.subCustomerRef } },
      ClassRef: { value: map.classRef },
    },
  };
}

// Build the balanced weekly job-costed journal entry:
//   Dr 5110 job wages, Dr 5120 job fringe, Cr 2110 wages payable, Cr 2140 fringe
//   payable. Every line carries the project sub-customer and the Public Works
//   class. Wages = reg + ot + dt (basePayCents); fringe = fringePayCents.
export function buildJournalEntry(
  computed: PayrollComputed,
  map: QboAccountMapping,
  opts: BuildJournalEntryOptions = {},
): QboJournalEntryPayload {
  const wagesCents = computed.totals.basePayCents;
  const fringeCents = computed.totals.fringePayCents;
  return {
    DocNumber: opts.docNumber,
    PrivateNote: opts.privateNote,
    Line: [
      jobLine(wagesCents, 'Debit', map.jobWagesAccountRef, 'Job labor, wages', map),
      jobLine(fringeCents, 'Debit', map.jobFringeAccountRef, 'Job labor, fringe', map),
      jobLine(wagesCents, 'Credit', map.wagesPayableAccountRef, 'Wages payable', map),
      jobLine(fringeCents, 'Credit', map.fringePayableAccountRef, 'Fringe benefits payable', map),
    ],
  };
}

// Re-sum the posted amounts back to cents, for the balance tie-out test.
export function journalEntryTotalsCents(je: QboJournalEntryPayload): {
  debitCents: number;
  creditCents: number;
} {
  let debitCents = 0;
  let creditCents = 0;
  for (const l of je.Line) {
    const cents = new Decimal(l.Amount).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
    if (l.JournalEntryLineDetail.PostingType === 'Debit') debitCents += cents;
    else creditCents += cents;
  }
  return { debitCents, creditCents };
}

// Stable identifiers for idempotent posting. DocNumber is the human-readable key
// and the cold-start reconciliation key (query QBO by DocNumber before creating a
// duplicate). The Request-Id is stable per payroll so Intuit de-dupes retries of
// the same claim.
// DocNumber must be unique within a QBO realm. payroll_number is unique only per
// project, but a realm spans a client's many projects, so the payroll id is mixed
// in to avoid a cross-project collision (which would otherwise make the
// reconciliation query adopt the wrong journal entry).
export function qboDocNumber(payrollId: string, payrollNumber: number): string {
  return `PR-${payrollNumber}-${payrollId.replace(/-/g, '').slice(0, 6)}`;
}

export function qboRequestId(payrollId: string): string {
  return `plumbline-${payrollId}`;
}

// --- OAuth 2.0 and posting (network; requires Intuit env vars) ------------

export const QBO_SCOPE = 'com.intuit.quickbooks.accounting';

export interface IntuitConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  env: 'sandbox' | 'production';
}

export function getIntuitConfig(): IntuitConfig {
  const clientId = process.env.INTUIT_CLIENT_ID;
  const clientSecret = process.env.INTUIT_CLIENT_SECRET;
  const redirectUri = process.env.INTUIT_REDIRECT_URI;
  const env = process.env.INTUIT_ENV === 'production' ? 'production' : 'sandbox';
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error('Intuit OAuth env vars are not set (INTUIT_CLIENT_ID, INTUIT_CLIENT_SECRET, INTUIT_REDIRECT_URI)');
  }
  return { clientId, clientSecret, redirectUri, env };
}

export function qboApiBase(env: 'sandbox' | 'production'): string {
  return env === 'production'
    ? 'https://quickbooks.api.intuit.com'
    : 'https://sandbox-quickbooks.api.intuit.com';
}

export function buildAuthorizeUrl(state: string): string {
  const cfg = getIntuitConfig();
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    scope: QBO_SCOPE,
    redirect_uri: cfg.redirectUri,
    state,
  });
  return `https://appcenter.intuit.com/connect/oauth2?${params.toString()}`;
}

export interface QboTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  x_refresh_token_expires_in?: number;
  token_type: string;
}

async function tokenRequest(body: URLSearchParams): Promise<QboTokens> {
  const cfg = getIntuitConfig();
  const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
  const res = await fetch('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body,
  });
  if (!res.ok) {
    throw new Error(`Intuit token request failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as QboTokens;
}

export function exchangeCodeForTokens(code: string): Promise<QboTokens> {
  const cfg = getIntuitConfig();
  return tokenRequest(
    new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri }),
  );
}

export function refreshAccessToken(refreshToken: string): Promise<QboTokens> {
  return tokenRequest(new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }));
}

// Pinned, env-overridable minor version so the posted schema is reproducible and
// Intuit's deprecation calendar can be tracked without a code change.
export function qboMinorVersion(): string {
  return process.env.INTUIT_MINORVERSION || '75';
}

export function parseIntuitFault(bodyText: string): string {
  try {
    const json = JSON.parse(bodyText) as { Fault?: { Error?: Array<{ code?: string; Message?: string; Detail?: string }> } };
    const errors = json?.Fault?.Error;
    if (Array.isArray(errors) && errors.length > 0) {
      return errors.map((e) => [e.code, e.Message, e.Detail].filter(Boolean).join(' ')).join('; ');
    }
  } catch {
    // not JSON; fall through
  }
  return bodyText.slice(0, 500);
}

export class QboApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'QboApiError';
  }
}

export interface QboPostResult {
  id?: string;
  syncToken?: string;
  raw: unknown;
}

export async function postJournalEntry(args: {
  realmId: string;
  accessToken: string;
  payload: QboJournalEntryPayload;
  env?: 'sandbox' | 'production';
  requestId?: string;
}): Promise<QboPostResult> {
  const env = args.env ?? (process.env.INTUIT_ENV === 'production' ? 'production' : 'sandbox');
  const url = `${qboApiBase(env)}/v3/company/${args.realmId}/journalentry?minorversion=${qboMinorVersion()}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${args.accessToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (args.requestId) headers['Request-Id'] = args.requestId;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(args.payload),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new QboApiError(res.status, parseIntuitFault(text));
  }
  const json = text ? (JSON.parse(text) as { JournalEntry?: { Id?: string; SyncToken?: string } }) : {};
  return { id: json?.JournalEntry?.Id, syncToken: json?.JournalEntry?.SyncToken, raw: json };
}

// Cold-start reconciliation: find a JournalEntry already posted under this
// DocNumber (PR-<n>) so a crash between Intuit's 200 and our DB write does not
// cause a duplicate on retry.
export async function queryJournalEntryByDocNumber(args: {
  realmId: string;
  accessToken: string;
  docNumber: string;
  env?: 'sandbox' | 'production';
}): Promise<{ id: string; syncToken: string } | null> {
  const env = args.env ?? (process.env.INTUIT_ENV === 'production' ? 'production' : 'sandbox');
  const query = `select * from JournalEntry where DocNumber = '${args.docNumber.replace(/'/g, "''")}'`;
  const url = `${qboApiBase(env)}/v3/company/${args.realmId}/query?query=${encodeURIComponent(query)}&minorversion=${qboMinorVersion()}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${args.accessToken}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { QueryResponse?: { JournalEntry?: Array<{ Id: string; SyncToken: string }> } };
  const found = json?.QueryResponse?.JournalEntry?.[0];
  return found ? { id: found.Id, syncToken: found.SyncToken } : null;
}

// Revoke a refresh token at Intuit (required by Intuit production review and for a
// clean disconnect; deleting the local row alone leaves a live grant).
export async function revokeQboToken(token: string): Promise<void> {
  const cfg = getIntuitConfig();
  const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
  await fetch('https://developer.api.intuit.com/v2/oauth2/tokens/revoke', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ token }),
    signal: AbortSignal.timeout(15_000),
  });
}
