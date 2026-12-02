import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { loadPayrollContext } from '@/lib/db/queries';
import { computePayroll, validatePayroll } from '@/lib/engine';

// Deterministic validation. Optionally persists edited hours first (draft only),
// then runs the engine and the rule checks. No model involved.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'not authenticated' }, { status: 401 });

  let ctx = await loadPayrollContext(supabase, id);
  if (!ctx) return NextResponse.json({ error: 'payroll not found or not accessible' }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as { lines?: { id: string; days: number[] }[] };
  // Hours persist only on an editable draft: a submitted draft is locked until
  // the approver acts (also enforced by the payroll_lines trigger).
  if (body.lines?.length && ctx.payroll.status === 'draft' && ctx.payroll.review_state !== 'submitted') {
    for (const line of body.lines) {
      const days = line.days.slice(0, 7).map((h) => Math.max(0, Math.min(16, Number(h) || 0)));
      const { error } = await supabase
        .from('payroll_lines')
        .update({ hours_by_day_json: days })
        .eq('id', line.id)
        .eq('payroll_id', id);
      if (error) return NextResponse.json({ error: error.message }, { status: 403 });
    }
    const reloaded = await loadPayrollContext(supabase, id);
    if (reloaded) ctx = reloaded;
  }

  const computed = computePayroll(ctx.inputs);
  const flags = validatePayroll(ctx.inputs);
  return NextResponse.json({ computed, flags, status: ctx.payroll.status });
}
