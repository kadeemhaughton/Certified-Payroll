import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { exchangeCodeForTokens } from '@/lib/integrations/qbo';
import { encryptSecret } from '@/lib/crypto';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

// Intuit OAuth callback. Verifies the nonce, exchanges the code, and stores the
// tokens encrypted (AES-256-GCM) per firm_client in qbo_connections.
export async function GET(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'not authenticated' }, { status: 401 });

  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const realmId = url.searchParams.get('realmId');

  const cookieStore = await cookies();
  const nonce = cookieStore.get('qbo_oauth_nonce')?.value;
  const clientId = cookieStore.get('qbo_oauth_client')?.value;

  if (!code || !state || !realmId || !nonce || !clientId) {
    return NextResponse.json({ error: 'missing OAuth parameters' }, { status: 400 });
  }
  if (state !== `${clientId}:${nonce}`) {
    return NextResponse.json({ error: 'OAuth state mismatch' }, { status: 400 });
  }

  try {
    const tokens = await exchangeCodeForTokens(code);
    const env = process.env.INTUIT_ENV === 'production' ? 'production' : 'sandbox';
    const { error } = await supabase.from('qbo_connections').upsert({
      firm_client_id: clientId,
      realm_id: realmId,
      env,
      access_token_enc: encryptSecret(tokens.access_token),
      refresh_token_enc: encryptSecret(tokens.refresh_token),
      expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
      refresh_expires_at: tokens.x_refresh_token_expires_in
        ? new Date(Date.now() + tokens.x_refresh_token_expires_in * 1000).toISOString()
        : null,
      needs_reauth: false,
      updated_at: new Date().toISOString(),
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 403 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }

  const res = NextResponse.redirect(new URL('/integrations?connected=1', url.origin));
  res.cookies.delete('qbo_oauth_nonce');
  res.cookies.delete('qbo_oauth_client');
  return res;
}
