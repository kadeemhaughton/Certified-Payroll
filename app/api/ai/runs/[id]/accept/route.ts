import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { acceptAiRun } from '@/lib/ai/log';

export const runtime = 'nodejs';

// Record a human's decision on an AI draft: accepted=true when they used it,
// accepted=false when they overrode or rejected it. RLS scopes the update to the
// acting user's assigned client; reviewed_by is the session user, never the body.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as { accepted?: boolean };
  const accepted = body.accepted !== false; // default true
  const ok = await acceptAiRun(supabase, id, gate.user.userId, accepted);
  if (!ok) return NextResponse.json({ error: 'ai run not found or not accessible' }, { status: 404 });
  return NextResponse.json({ ok: true, accepted });
}
