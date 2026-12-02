import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, loadPayrollContext, resolveComputed } from '@/lib/db/queries';

// Everything the payroll workspace needs for one payroll: the editable line rows
// (with their ids), the header context, the signed-in user's role, and whether
// they may certify.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const session = await getSessionUser(supabase);
  if (!session) return NextResponse.json({ error: 'not authenticated' }, { status: 401 });

  const ctx = await loadPayrollContext(supabase, id);
  if (!ctx) return NextResponse.json({ error: 'payroll not found or not accessible' }, { status: 404 });

  const lines = ctx.inputs.map((inp, i) => ({
    id: ctx.lineIds[i],
    workerName: inp.workerName,
    classification: inp.classification,
    days: inp.days,
    ssnLast4: inp.ssnLast4,
    apprentice: inp.apprentice ?? false,
    baseRate: inp.base,
    fringeRate: inp.fringe,
  }));

  const canCertify =
    (session.role === 'onshore_approver' || session.role === 'admin') && ctx.payroll.status === 'draft';

  return NextResponse.json({
    payroll: {
      id: ctx.payroll.id,
      payrollNumber: ctx.payroll.payroll_number,
      weekEnding: ctx.payroll.week_ending,
      status: ctx.payroll.status,
      certifiedAt: ctx.payroll.certified_at,
    },
    context: ctx.exportContext,
    lines,
    role: session.role,
    canCertify,
    certifiedSnapshot: ctx.payroll.computed_json ? resolveComputed(ctx).computed : null,
  });
}
