import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { createPayrollLine } from '@/lib/payroll/lines';

export const runtime = 'nodejs';

// Add a worker line to a draft payroll. The rate is resolved to a determination
// server-side; the engine computes money from that determination, so the line
// ties out like any other. Nothing certifies here.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    classification?: string;
    ssnLast4?: string;
    days?: number[];
  };

  const result = await createPayrollLine(supabase, id, {
    name: body.name ?? '',
    classification: body.classification ?? '',
    ssnLast4: body.ssnLast4,
    days: Array.isArray(body.days) ? body.days : [8, 8, 8, 8, 8, 0, 0],
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({
    ok: true,
    lineId: result.lineId,
    determinationId: result.determinationId,
    determinationResolved: result.determinationId != null,
  });
}
