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

  const isApprover = session.role === 'onshore_approver' || session.role === 'admin';
  const isPreparer = session.role === 'offshore_preparer' || session.role === 'admin';
  const reviewState = ctx.payroll.review_state;
  const isDraft = ctx.payroll.status === 'draft';
  const canSubmit = isPreparer && isDraft && (reviewState === 'preparing' || reviewState === 'changes_requested');
  const canRequestChanges = isApprover && isDraft && reviewState === 'submitted';
  const canCertify = isApprover && isDraft && reviewState === 'submitted';

  return NextResponse.json({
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
  });
}
