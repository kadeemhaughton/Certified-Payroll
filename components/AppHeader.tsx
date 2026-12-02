import Link from 'next/link';
import type { SessionUser } from '@/lib/db/queries';

const ROLE_LABEL: Record<string, string> = {
  offshore_preparer: 'Preparer',
  onshore_approver: 'Approver',
  admin: 'Admin',
};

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
              <Link href="/dashboard">Dashboard</Link>
              <Link href="/payroll">Certified payroll</Link>
              <Link href="/compliance">Compliance</Link>
              <Link href="/rates">Wage rates</Link>
              <Link href="/regulatory-watch">Regulatory watch</Link>
              <Link href="/integrations">Integrations</Link>
              {session.role === 'admin' ? <Link href="/admin">Admin</Link> : null}
            </nav>
            <div className="spacer" />
            <div className="who">
              <b>{session.fullName || session.email}</b>{' '}
              {session.role ? <span className="rolechip">{ROLE_LABEL[session.role] ?? session.role}</span> : null}
            </div>
            <Link className="btn sm" href="/logout">
              Sign out
            </Link>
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
