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
