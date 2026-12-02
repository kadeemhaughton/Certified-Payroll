'use client';

import { useState } from 'react';

export function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    // The server set the session cookie on the response (an HTTP Set-Cookie the
    // browser commits before this resolves), so a full-document navigation carries
    // it and every server render is authenticated. A hard navigation (not
    // router.push) also starts the App Router client cache clean.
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
