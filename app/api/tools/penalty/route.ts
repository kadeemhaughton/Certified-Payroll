import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { lateRecordPenaltyDollars } from '@/lib/compliance/audit-clock';

export const runtime = 'nodejs';

// Late certified-payroll-record penalty reference (Labor Code 1776): $100 per
// worker per calendar day for failure to produce records within 10 days. This is
// distinct from the 1775 underpayment penalty and the 1771.4 e-filing penalty. A
// what-if tool using the same function the audit clock uses; nothing is filed.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as { workers?: number; days?: number };
  const workers = Math.max(0, Math.floor(Number(body.workers) || 0));
  const days = Math.max(0, Math.floor(Number(body.days) || 0));

  return NextResponse.json({ dollars: lateRecordPenaltyDollars(workers, days), workers, days });
}
