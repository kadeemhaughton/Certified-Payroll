import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/guards';

// Set the per-client (optionally per-project) chart-of-accounts mapping used to
// build and post the journal entry. This routes money (which GL accounts the
// certified JE hits), so it is gated to the onshore approver/admin, matching the
// other money-affecting operations; RLS enforces the same server-side.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireRole(supabase, ['onshore_approver', 'admin']);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as {
    firmClientId?: string;
    projectId?: string | null;
    jobWagesAccountRef?: string;
    jobFringeAccountRef?: string;
    wagesPayableAccountRef?: string;
    fringePayableAccountRef?: string;
    subCustomerRef?: string;
    classRef?: string;
  };
  if (!body.firmClientId) return NextResponse.json({ error: 'firmClientId is required' }, { status: 400 });
  const refs = [
    body.jobWagesAccountRef,
    body.jobFringeAccountRef,
    body.wagesPayableAccountRef,
    body.fringePayableAccountRef,
    body.subCustomerRef,
    body.classRef,
  ];
  if (refs.some((r) => !r)) {
    return NextResponse.json({ error: 'all account, sub-customer, and class refs are required' }, { status: 400 });
  }

  const projectId = body.projectId ?? null;
  const payload = {
    firm_client_id: body.firmClientId,
    project_id: projectId,
    job_wages_account_ref: body.jobWagesAccountRef!,
    job_fringe_account_ref: body.jobFringeAccountRef!,
    wages_payable_account_ref: body.wagesPayableAccountRef!,
    fringe_payable_account_ref: body.fringePayableAccountRef!,
    sub_customer_ref: body.subCustomerRef!,
    class_ref: body.classRef!,
    updated_at: new Date().toISOString(),
  };

  const lookup = supabase.from('qbo_account_mappings').select('id').eq('firm_client_id', body.firmClientId);
  const { data: existing } = await (projectId ? lookup.eq('project_id', projectId) : lookup.is('project_id', null)).maybeSingle();

  const result = existing
    ? await supabase.from('qbo_account_mappings').update(payload).eq('id', existing.id)
    : await supabase.from('qbo_account_mappings').insert(payload);
  if (result.error) return NextResponse.json({ error: result.error.message }, { status: 403 });
  return NextResponse.json({ ok: true });
}
