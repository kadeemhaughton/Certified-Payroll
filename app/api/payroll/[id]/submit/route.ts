import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/guards';

// Preparer submits a draft for approver review (review_state -> submitted). The
// authoritative gate is submit_for_review() in the database.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireRole(supabase, ['offshore_preparer', 'admin']);
  if (!gate.ok) return gate.response;
  const { data, error } = await supabase.rpc('submit_for_review', { p_payroll_id: id });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  return NextResponse.json({ payroll: data });
}
