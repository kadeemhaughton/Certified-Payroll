import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/guards';
import type { Database } from '@/lib/db/database.types';

export const runtime = 'nodejs';

type PayrollStatus = Database['public']['Enums']['payroll_status'];

// Advance a certified payroll through the external filing milestones. Role and
// transition are enforced in advance_payroll_filing() (SECURITY DEFINER); this
// route is the onshore_approver/admin gate and surfaces an invalid transition as
// a 409. computed_json stays frozen, so the certified figures never change.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireRole(supabase, ['onshore_approver', 'admin']);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as { target?: string };
  if (body.target !== 'lcp_review' && body.target !== 'filed') {
    return NextResponse.json({ error: "target must be 'lcp_review' or 'filed'" }, { status: 400 });
  }

  const { data, error } = await supabase.rpc('advance_payroll_filing', {
    p_payroll_id: id,
    p_target: body.target as PayrollStatus,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  return NextResponse.json({ ok: true, payroll: data });
}
