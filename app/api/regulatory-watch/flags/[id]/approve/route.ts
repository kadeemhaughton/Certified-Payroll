import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/guards';
import { revalidateAfterApproval } from '@/lib/regwatch/revalidate-db';

// Approve a pending determination change: the SECURITY DEFINER function makes it
// in force (and materializes any predetermined increases), then the open draft
// payrolls that resolve to the affected classification are re-validated.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireRole(supabase, ['onshore_approver', 'admin']);
  if (!gate.ok) return gate.response;

  const { data, error } = await supabase.rpc('approve_regulatory_flag', { p_flag_id: id });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });

  const revalidation = await revalidateAfterApproval(supabase, data.id);
  return NextResponse.json({ determination: data, revalidation });
}
