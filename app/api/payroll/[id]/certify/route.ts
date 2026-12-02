import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { loadPayrollContext } from '@/lib/db/queries';
import { computePayroll } from '@/lib/engine';
import type { Json } from '@/lib/db/database.types';

// Certification. The onshore_approver gate, the immutable computed_json snapshot,
// and the audit_log entry are all enforced inside the certify_payroll database
// function, so a preparer calling this gets a database error, not a certified
// payroll.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'not authenticated' }, { status: 401 });

  const ctx = await loadPayrollContext(supabase, id);
  if (!ctx) return NextResponse.json({ error: 'payroll not found or not accessible' }, { status: 404 });
  if (ctx.payroll.status !== 'draft') {
    return NextResponse.json({ error: `payroll is not in draft status (currently ${ctx.payroll.status})` }, { status: 409 });
  }

  const computed = computePayroll(ctx.inputs);
  const { data, error } = await supabase.rpc('certify_payroll', {
    p_payroll_id: id,
    p_computed: computed as unknown as Json,
  });
  if (error) {
    // The submit-before-certify precondition is a workflow state error, not an
    // authorization failure.
    const status = /submitted for review/i.test(error.message) ? 409 : 403;
    return NextResponse.json({ error: error.message }, { status });
  }
  return NextResponse.json({ payroll: data, computed });
}
