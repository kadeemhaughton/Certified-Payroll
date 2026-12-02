// Data access layer. Every query runs through a Supabase client bound to the
// signed-in user, so RLS decides what is visible. loadPayrollContext resolves a
// payroll into the engine's PayrollLineInput[] (worker -> classification ->
// determination rate) and the export header context. resolveComputed returns the
// immutable certified snapshot when present, otherwise a live computation.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables } from '@/lib/db/database.types';
import { computePayroll, type PayrollComputed, type PayrollLineInput } from '@/lib/engine';
import type { ExportContext } from '@/lib/integrations/context';

export type DbClient = SupabaseClient<Database>;
export type UserRole = Database['public']['Enums']['user_role'];

export interface SessionUser {
  userId: string;
  email: string | null;
  role: UserRole | null;
  fullName: string | null;
}

export async function getSessionUser(supabase: DbClient): Promise<SessionUser | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from('user_profiles')
    .select('role, full_name')
    .eq('id', user.id)
    .maybeSingle();
  return {
    userId: user.id,
    email: user.email ?? null,
    role: profile?.role ?? null,
    fullName: profile?.full_name ?? null,
  };
}

export async function listAssignedClients(supabase: DbClient): Promise<Tables<'firm_clients'>[]> {
  const { data } = await supabase.from('firm_clients').select('*').order('name');
  return data ?? [];
}

export async function listProjects(supabase: DbClient, firmClientId: string): Promise<Tables<'projects'>[]> {
  const { data } = await supabase
    .from('projects')
    .select('*')
    .eq('firm_client_id', firmClientId)
    .order('name');
  return data ?? [];
}

export async function listPayrolls(supabase: DbClient, projectId: string): Promise<Tables<'payrolls'>[]> {
  const { data } = await supabase
    .from('payrolls')
    .select('*')
    .eq('project_id', projectId)
    .order('payroll_number', { ascending: false });
  return data ?? [];
}

export interface PayrollContext {
  payroll: Tables<'payrolls'>;
  project: Tables<'projects'>;
  client: Tables<'firm_clients'>;
  firmClientId: string;
  inputs: PayrollLineInput[];
  lineIds: string[]; // aligned index-for-index with inputs
  exportContext: ExportContext;
}

export async function loadPayrollContext(
  supabase: DbClient,
  payrollId: string,
): Promise<PayrollContext | null> {
  const { data: payroll } = await supabase.from('payrolls').select('*').eq('id', payrollId).maybeSingle();
  if (!payroll) return null;
  const { data: project } = await supabase
    .from('projects')
    .select('*')
    .eq('id', payroll.project_id)
    .maybeSingle();
  if (!project) return null;
  const { data: client } = await supabase
    .from('firm_clients')
    .select('*')
    .eq('id', project.firm_client_id)
    .maybeSingle();
  if (!client) return null;

  const { data: lineData } = await supabase
    .from('payroll_lines')
    .select('*')
    .eq('payroll_id', payrollId)
    .order('created_at', { ascending: true });
  const lines = lineData ?? [];

  const detIds = [...new Set(lines.map((l) => l.determination_id).filter((x): x is string => Boolean(x)))];
  const workerIds = [...new Set(lines.map((l) => l.worker_id).filter((x): x is string => Boolean(x)))];

  const { data: dets } = await supabase.from('determinations').select('*').in('id', detIds);
  const { data: workers } = await supabase.from('workers').select('*').in('id', workerIds);
  const detById = new Map((dets ?? []).map((d) => [d.id, d]));
  const workerById = new Map((workers ?? []).map((w) => [w.id, w]));

  const inputs: PayrollLineInput[] = lines.map((l) => {
    const det = l.determination_id ? detById.get(l.determination_id) : undefined;
    const worker = l.worker_id ? workerById.get(l.worker_id) : undefined;
    const days = Array.isArray(l.hours_by_day_json)
      ? (l.hours_by_day_json as number[])
      : [0, 0, 0, 0, 0, 0, 0];
    return {
      workerName: worker?.name ?? 'Unknown worker',
      classification: l.classification,
      base: det ? det.base_rate_cents / 100 : 0,
      fringe: det ? det.fringe_rate_cents / 100 : 0,
      days,
      ssnLast4: worker?.ssn_last4 ?? 'XXXX',
      detCode: det?.det_code ?? null,
      county: det?.county ?? null,
      apprentice: /apprentice/i.test(l.classification),
      workerId: l.worker_id,
      determinationId: l.determination_id,
    };
  });

  const exportContext: ExportContext = {
    contractorName: client.name,
    pwcrNumber: client.pwcr_number ?? '',
    projectName: project.name,
    dirProjectId: project.dir_project_id ?? '',
    awardingBody: project.awarding_body ?? '',
    county: project.county ?? '',
    weekEnding: payroll.week_ending,
    payrollNumber: payroll.payroll_number,
  };

  const lineIds = lines.map((l) => l.id);
  return { payroll, project, client, firmClientId: client.id, inputs, lineIds, exportContext };
}

export interface PayrollLineView {
  id: string;
  workerName: string;
  classification: string;
  days: number[];
  ssnLast4: string;
  apprentice: boolean;
  baseRate: number;
  fringeRate: number;
}

export interface PayrollWorkspaceData {
  payroll: {
    id: string;
    payrollNumber: number;
    weekEnding: string;
    status: string;
    reviewState: string | null;
    submittedAt: string | null;
    reviewNote: string | null;
    certifiedAt: string | null;
  };
  context: ExportContext;
  lines: PayrollLineView[];
  role: UserRole | null;
  canSubmit: boolean;
  canRequestChanges: boolean;
  canCertify: boolean;
  certifiedSnapshot: PayrollComputed | null;
}

// Everything the payroll workspace needs for one payroll, assembled once so the
// server component (initial render) and the GET /api/payroll/[id] route (payroll
// switches) return exactly the same shape. Rendering the first payroll from the
// server means the page shows its data immediately, without a client fetch that
// could fail if the browser session is not carried on XHR requests.
export async function buildPayrollWorkspaceData(
  supabase: DbClient,
  payrollId: string,
  session: SessionUser,
): Promise<PayrollWorkspaceData | null> {
  const ctx = await loadPayrollContext(supabase, payrollId);
  if (!ctx) return null;

  const lines: PayrollLineView[] = ctx.inputs.map((inp, i) => ({
    id: ctx.lineIds[i],
    workerName: inp.workerName,
    classification: inp.classification,
    days: inp.days,
    ssnLast4: inp.ssnLast4 ?? 'XXXX',
    apprentice: inp.apprentice ?? false,
    baseRate: inp.base,
    fringeRate: inp.fringe,
  }));

  const isApprover = session.role === 'onshore_approver' || session.role === 'admin';
  const isPreparer = session.role === 'offshore_preparer' || session.role === 'admin';
  const reviewState = ctx.payroll.review_state;
  const isDraft = ctx.payroll.status === 'draft';
  const canSubmit = isPreparer && isDraft && (reviewState === 'preparing' || reviewState === 'changes_requested');
  const canRequestChanges = isApprover && isDraft && reviewState === 'submitted';
  const canCertify = isApprover && isDraft && reviewState === 'submitted';

  return {
    payroll: {
      id: ctx.payroll.id,
      payrollNumber: ctx.payroll.payroll_number,
      weekEnding: ctx.payroll.week_ending,
      status: ctx.payroll.status,
      reviewState,
      submittedAt: ctx.payroll.submitted_at,
      reviewNote: ctx.payroll.review_note,
      certifiedAt: ctx.payroll.certified_at,
    },
    context: ctx.exportContext,
    lines,
    role: session.role,
    canSubmit,
    canRequestChanges,
    canCertify,
    certifiedSnapshot: ctx.payroll.computed_json ? resolveComputed(ctx).computed : null,
  };
}

export interface AuditRequestRow {
  id: string;
  firmClientId: string;
  firmClientName: string | null;
  projectId: string | null;
  projectName: string | null;
  fromParty: string | null;
  requestText: string | null;
  receivedOn: string | null;
  dueOn: string | null;
  status: 'open' | 'closed';
  responsePath: string | null;
}

export async function listAuditRequests(supabase: DbClient): Promise<AuditRequestRow[]> {
  const { data } = await supabase.from('audit_requests').select('*').order('due_on', { ascending: true });
  const rows = data ?? [];
  const clientIds = [...new Set(rows.map((r) => r.firm_client_id))];
  const projectIds = [...new Set(rows.map((r) => r.project_id).filter((x): x is string => Boolean(x)))];
  const { data: clients } = await supabase.from('firm_clients').select('id, name').in('id', clientIds);
  const { data: projects } = await supabase.from('projects').select('id, name').in('id', projectIds);
  const clientName = new Map((clients ?? []).map((c) => [c.id, c.name]));
  const projectName = new Map((projects ?? []).map((p) => [p.id, p.name]));
  return rows.map((r) => ({
    id: r.id,
    firmClientId: r.firm_client_id,
    firmClientName: clientName.get(r.firm_client_id) ?? null,
    projectId: r.project_id,
    projectName: r.project_id ? (projectName.get(r.project_id) ?? null) : null,
    fromParty: r.from_party,
    requestText: r.request_text,
    receivedOn: r.received_on,
    dueOn: r.due_on,
    status: r.status,
    responsePath: r.response_path,
  }));
}

export interface WatchFlagRow {
  id: string;
  status: string;
  provider: string | null;
  county: string | null;
  craft: string | null;
  classification: string | null;
  cycleId: string | null;
  proposedBaseRateCents: number | null;
  proposedFringeRateCents: number | null;
  proposedEffectiveOn: string | null;
  sourceUrl: string | null;
  diff: unknown;
  rejectReason: string | null;
  createdAt: string;
}

export async function listWatchFlags(supabase: DbClient): Promise<WatchFlagRow[]> {
  const { data } = await supabase
    .from('regulatory_watch_flags')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  return (data ?? []).map((f) => ({
    id: f.id,
    status: f.status,
    provider: f.provider,
    county: f.county,
    craft: f.craft,
    classification: f.classification,
    cycleId: f.cycle_id,
    proposedBaseRateCents: f.proposed_base_rate_cents,
    proposedFringeRateCents: f.proposed_fringe_rate_cents,
    proposedEffectiveOn: f.proposed_effective_on,
    sourceUrl: f.source_url,
    diff: f.diff_json,
    rejectReason: f.reject_reason,
    createdAt: f.created_at,
  }));
}

export interface ProjectRef {
  id: string;
  name: string;
  firmClientId: string;
}

export async function listAllProjects(supabase: DbClient): Promise<ProjectRef[]> {
  const { data } = await supabase.from('projects').select('id, name, firm_client_id').order('name');
  return (data ?? []).map((p) => ({ id: p.id, name: p.name, firmClientId: p.firm_client_id }));
}

// Certified payrolls use the frozen snapshot; drafts compute live. This is what
// keeps a filed report immune to a later rate change.
export function resolveComputed(ctx: PayrollContext): {
  computed: PayrollComputed;
  source: 'snapshot' | 'live';
} {
  if (ctx.payroll.computed_json) {
    return { computed: ctx.payroll.computed_json as unknown as PayrollComputed, source: 'snapshot' };
  }
  return { computed: computePayroll(ctx.inputs), source: 'live' };
}
