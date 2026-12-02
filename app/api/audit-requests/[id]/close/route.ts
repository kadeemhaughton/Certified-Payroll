import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/guards';

// Close (resolve) an audit request. close_audit_request() enforces the
// onshore_approver/admin role and writes the audit_log entry.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireRole(supabase, ['onshore_approver', 'admin']);
  if (!gate.ok) return gate.response;
  const { data, error } = await supabase.rpc('close_audit_request', { p_id: id });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  return NextResponse.json({ auditRequest: data });
}
