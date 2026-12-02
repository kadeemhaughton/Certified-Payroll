import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { loadPayrollContext } from '@/lib/db/queries';
import { computePayroll, validatePayroll } from '@/lib/engine';
import { explainFlags, EXPLAIN_VERSION } from '@/lib/ai/features/explain-validation';
import { logFeatureRun } from '@/lib/ai/log';

export const runtime = 'nodejs';

// Feature 6.4: explain the engine's validation flags and suggest fixes. Fully
// deterministic (no model, no network, no key). The flags and figures come from
// the engine on the server, never the request body, so an explanation can never
// contradict what the engine computed. Returns a draft only; applying a fix is a
// separate human action that edits the draft payroll and re-runs the engine.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as { payrollId?: string };
  if (!body.payrollId) return NextResponse.json({ error: 'payrollId is required' }, { status: 400 });

  const ctx = await loadPayrollContext(supabase, body.payrollId);
  if (!ctx) return NextResponse.json({ error: 'payroll not found or not accessible' }, { status: 404 });

  const computed = computePayroll(ctx.inputs);
  const flags = validatePayroll(ctx.inputs);
  const entries = explainFlags({ flags, computed });

  const aiRunId = await logFeatureRun(supabase, {
    feature: 'explain_validation',
    firmClientId: ctx.firmClientId,
    inputRef: `payroll:${body.payrollId}`,
    provider: 'deterministic',
    model: `deterministic@explain-${EXPLAIN_VERSION}`,
    usedModel: false,
    output: entries,
  });

  return NextResponse.json({ entries, flags, aiRunId, provider: 'deterministic', usedModel: false });
}
