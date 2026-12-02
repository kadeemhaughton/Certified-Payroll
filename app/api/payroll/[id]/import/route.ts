import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { createPayrollLine } from '@/lib/payroll/lines';

export const runtime = 'nodejs';

// Import confirmed timesheet rows into a draft payroll as worker lines. This is
// the human-accept step behind the ingest-timesheet preview: the preparer has
// reviewed the extracted rows, and only now are lines created. Each row goes
// through the same createPayrollLine path, so money still comes from the engine.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as {
    rows?: { name?: string; classification?: string | null; hours_by_day?: number[]; days?: number[] }[];
  };
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length === 0) return NextResponse.json({ error: 'rows is required' }, { status: 400 });

  const created: string[] = [];
  const failed: { name: string; error: string }[] = [];
  for (const r of rows) {
    const res = await createPayrollLine(supabase, id, {
      name: r.name ?? '',
      classification: (r.classification ?? '') || '',
      days: r.hours_by_day ?? r.days ?? [],
    });
    if (res.ok) {
      created.push(res.lineId);
    } else {
      // A payroll-level failure (not draft / not found) applies to every row, so
      // stop rather than repeat it per row.
      if (res.status === 409 || res.status === 404) {
        return NextResponse.json({ error: res.error, created: created.length, failed }, { status: res.status });
      }
      failed.push({ name: r.name ?? '', error: res.error });
    }
  }
  return NextResponse.json({ ok: true, created: created.length, failed });
}
