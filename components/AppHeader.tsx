import type { SessionUser } from '@/lib/db/queries';

const ROLE_LABEL: Record<string, string> = {
  offshore_preparer: 'Preparer',
  onshore_approver: 'Approver',
  admin: 'Admin',
};

// Navigation uses plain anchors (full-document navigation) rather than next/link
// client navigation on purpose. Each click is then an ordinary page request that
// carries the session cookie and is authenticated by the server. Client-side
// (soft) navigation issues an in-app fetch that some browsers, notably iOS
// Safari, would not authenticate even with a valid session, which made protected
// pages bounce to the sign-in form while the header still showed a signed-in user.
export function AppHeader({ session }: { session: SessionUser | null }) {
  return (
    <header className="topbar">
      <div className="inner">
        <div className="brand">
          Plumb<span>line</span>
        </div>
        {session ? (
          <>
            <nav className="nav">
              <a href="/dashboard">Dashboard</a>
              <a href="/payroll">Certified payroll</a>
              <a href="/compliance">Compliance</a>
              <a href="/rates">Wage rates</a>
              <a href="/regulatory-watch">Regulatory watch</a>
              <a href="/integrations">Integrations</a>
              {session.role === 'admin' ? <a href="/admin">Admin</a> : null}
            </nav>
            <div className="spacer" />
            <div className="who">
              <b>{session.fullName || session.email}</b>{' '}
              {session.role ? <span className="rolechip">{ROLE_LABEL[session.role] ?? session.role}</span> : null}
            </div>
            <a className="btn sm" href="/logout">
              Sign out
            </a>
          </>
        ) : (
          <>
            <div className="spacer" />
            <span className="help">Public works compliance</span>
          </>
        )}
      </div>
    </header>
  );
}
