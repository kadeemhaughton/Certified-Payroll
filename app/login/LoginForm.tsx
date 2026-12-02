'use client';

import { useEffect, useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';

export function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Safety net for a client cache left over from before a deploy. If this form
  // is ever shown while a real session already exists (for example an App Router
  // cache entry that still holds the logged-out view of a protected route), leave
  // for the app with a full navigation so the server re-renders authenticated.
  // getUser() validates against the auth server, so a stale or revoked local
  // session returns null and does NOT bounce, which rules out a redirect loop.
  useEffect(() => {
    let active = true;
    const supabase = createSupabaseBrowserClient();
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (active && data.user) window.location.assign('/payroll');
      })
      .catch(() => {
        /* no session: stay on the sign-in form */
      });
    return () => {
      active = false;
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setBusy(false);
      setError(error.message);
      return;
    }
    // Hard navigation (not router.push/refresh) so the browser issues a fresh
    // document request carrying the new auth cookies: the middleware refreshes
    // the session and every server component (layout and each page) re-renders
    // authenticated, and the App Router client cache starts clean. A soft
    // client navigation left stale logged-out entries in that cache, which made
    // every protected page bounce back to the sign-in form after login.
    window.location.assign('/payroll');
  }

  return (
    <div className="loginwrap">
      <div className="panel">
        <h1>Sign in</h1>
        <p className="sub">Plumbline certified payroll</p>
        <form className="formcol" onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {error ? <div className="banner crit">{error}</div> : null}
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
        <p className="help" style={{ marginTop: 14 }}>
          Demo accounts are created by the seed script (see the README). Approval and certification
          require the onshore approver account.
        </p>
      </div>
    </div>
  );
}
