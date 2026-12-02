import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Server-side sign-in with progressive enhancement. The sign-in form posts here
// natively, so it works even before (or without) client hydration: on a loaded
// device the page's JavaScript can be slow to attach, and a native form submit
// that the client never intercepts would otherwise do nothing. Signing in through
// the server client sets the session cookie with an HTTP Set-Cookie header, which
// the browser commits reliably (including on iOS Safari) before following the
// redirect, so every request afterward is authenticated.
export async function POST(req: Request) {
  const contentType = req.headers.get('content-type') ?? '';
  const isForm =
    contentType.includes('application/x-www-form-urlencoded') ||
    contentType.includes('multipart/form-data');

  let email = '';
  let password = '';
  if (isForm) {
    const form = await req.formData();
    email = String(form.get('email') ?? '').trim();
    password = String(form.get('password') ?? '');
  } else {
    let body: { email?: unknown; password?: unknown } = {};
    try {
      body = await req.json();
    } catch {
      // handled by the empty-field check below
    }
    email = typeof body.email === 'string' ? body.email.trim() : '';
    password = typeof body.password === 'string' ? body.password : '';
  }

  // Native form posts are answered with a redirect (so the no-JS path works);
  // JSON (fetch) posts are answered with JSON so the client can show inline errors.
  const fail = (msg: string, status = 401) =>
    isForm
      ? NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(msg)}`, req.url), 303)
      : NextResponse.json({ error: msg }, { status });

  if (!email || !password) return fail('Email and password are required.', 400);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return fail(error.message);

  return isForm
    ? NextResponse.redirect(new URL('/payroll', req.url), 303)
    : NextResponse.json({ ok: true });
}
