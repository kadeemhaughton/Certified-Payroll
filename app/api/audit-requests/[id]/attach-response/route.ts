import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { acceptAiRun } from '@/lib/ai/log';

// Attach the assembled response package path to an audit request. This is the
// single writer of response_path and the hook the Phase 3 assemble-response AI
// feature reuses after a human accepts its draft (passing an aiRunId).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;
  const body = (await req.json().catch(() => ({}))) as { responsePath?: string; aiRunId?: string };
  if (!body.responsePath) {
    return NextResponse.json({ error: 'responsePath is required' }, { status: 400 });
  }
  const { data, error } = await supabase.rpc('attach_audit_response', {
    p_id: id,
    p_response_path: body.responsePath,
    p_ai_run_id: body.aiRunId ?? (null as unknown as string),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  // When the response was assembled from an AI draft, record the human acceptance
  // on the ai_runs row too (attach_audit_response already logs source='ai').
  if (body.aiRunId) await acceptAiRun(supabase, body.aiRunId, gate.user.userId, true);
  return NextResponse.json({ auditRequest: data });
}
