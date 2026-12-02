import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/guards';

// Approver sends a submitted draft back to the preparer with a note
// (review_state -> changes_requested). Authoritative gate is request_changes().
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireRole(supabase, ['onshore_approver', 'admin']);
  if (!gate.ok) return gate.response;
  const body = (await req.json().catch(() => ({}))) as { note?: string };
  const { data, error } = await supabase.rpc('request_changes', {
    p_payroll_id: id,
    p_note: body.note ?? '',
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  return NextResponse.json({ payroll: data });
}
