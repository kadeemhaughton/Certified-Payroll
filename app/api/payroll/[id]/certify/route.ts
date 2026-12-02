import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { loadPayrollContext } from '@/lib/db/queries';
import { computePayroll, validatePayroll } from '@/lib/engine';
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

  // Never certify under penalty of perjury with an unresolved rate (zero pay on a
  // line with hours) or any other critical flag. The engine is the source of
  // truth for what is blocking.
  const blocking = validatePayroll(ctx.inputs).filter((f) => f.level === 'crit');
  if (blocking.length > 0) {
    return NextResponse.json(
      { error: `cannot certify: ${blocking.map((f) => f.message).join(' ')}`, flags: blocking },
      { status: 422 },
    );
  }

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
