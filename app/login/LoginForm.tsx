'use client';

import { useState } from 'react';

export function LoginForm({ initialError = null }: { initialError?: string | null }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);

  // JS-enhanced path: intercept the submit for a nicer experience (inline errors,
  // a busy state). If the page has not hydrated yet, this never runs and the form
  // posts natively to /api/auth/login instead, which still signs in and redirects.
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    let res: Response;
    try {
      res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
    } catch {
      setBusy(false);
      setError('Network error. Please try again.');
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}) as { error?: string });
      setBusy(false);
      setError(data.error ?? 'Sign in failed. Check your email and password.');
      return;
    }
    // The server set the session cookie on the response; a full-document
    // navigation carries it so every server render is authenticated.
    window.location.assign('/payroll');
  }

  return (
    <div className="loginwrap">
      <div className="panel">
        <h1>Sign in</h1>
        <p className="sub">Plumbline certified payroll</p>
        <form className="formcol" method="post" action="/api/auth/login" onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              name="email"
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
              name="password"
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
