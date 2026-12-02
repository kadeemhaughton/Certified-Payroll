import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { buildAuthorizeUrl } from '@/lib/integrations/qbo';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

// Start Intuit OAuth. The state carries the firm_client_id plus a nonce that is
// also set as an httpOnly cookie and verified on the callback.
export async function GET(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'not authenticated' }, { status: 401 });

  const clientId = new URL(req.url).searchParams.get('clientId');
  if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 });

  const nonce = randomUUID();
  let authorizeUrl: string;
  try {
    authorizeUrl = buildAuthorizeUrl(`${clientId}:${nonce}`);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }

  const res = NextResponse.redirect(authorizeUrl);
  const cookieOpts = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/', maxAge: 600 };
  res.cookies.set('qbo_oauth_nonce', nonce, cookieOpts);
  res.cookies.set('qbo_oauth_client', clientId, cookieOpts);
  return res;
}
