import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/guards';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireRole(supabase, ['onshore_approver', 'admin']);
  if (!gate.ok) return gate.response;
  const body = (await req.json().catch(() => ({}))) as { reason?: string };
  const { data, error } = await supabase.rpc('reject_regulatory_flag', {
    p_flag_id: id,
    p_reason: body.reason ?? '',
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  return NextResponse.json({ flag: data });
}
