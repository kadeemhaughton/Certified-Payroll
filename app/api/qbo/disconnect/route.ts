import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { revokeQboToken } from '@/lib/integrations/qbo';
import { decryptSecret } from '@/lib/crypto';

export const runtime = 'nodejs';

// Revoke the refresh token at Intuit and clear the connection. RLS scopes the
// connection row to clients the user is assigned to.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;
  const body = (await req.json().catch(() => ({}))) as { clientId?: string };
  if (!body.clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 });

  const { data: conn } = await supabase
    .from('qbo_connections')
    .select('refresh_token_enc')
    .eq('firm_client_id', body.clientId)
    .maybeSingle();
  if (conn?.refresh_token_enc) {
    try {
      await revokeQboToken(decryptSecret(conn.refresh_token_enc));
    } catch {
      // best effort; still clear the local row
    }
  }
  const { error } = await supabase.from('qbo_connections').delete().eq('firm_client_id', body.clientId);
  if (error) return NextResponse.json({ error: error.message }, { status: 403 });
  return NextResponse.json({ ok: true });
}
