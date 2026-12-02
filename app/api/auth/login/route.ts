import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Server-side sign-in. Signing in through the server client in a route handler
// sets the session cookie with an HTTP Set-Cookie header on this response, which
// the browser commits before the fetch resolves. That is reliable on iOS Safari,
// where a cookie written client-side (document.cookie) and then immediately
// followed by a navigation can be lost, leaving the session un-persisted so every
// request after the first reports "not authenticated".
export async function POST(req: Request) {
  let body: { email?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) {
    return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }

  // The session cookie was set on this response by the server client. The client
  // then does a full-document navigation so every server render is authenticated.
  return NextResponse.json({ ok: true });
}
