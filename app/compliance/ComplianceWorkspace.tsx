'use client';

import { useMemo, useState } from 'react';
import { auditClockStatus, type AuditClockLevel } from '@/lib/compliance/audit-clock';
import type { AuditRequestRow, ProjectRef } from '@/lib/db/queries';

interface ClientOption {
  id: string;
  name: string;
}

const LEVEL_CHIP: Record<AuditClockLevel, string> = {
  on_track: 'ok',
  at_risk: 'warn',
  overdue: 'crit',
  closed: 'neutral',
};

export function ComplianceWorkspace({
  asOf,
  role,
  clients,
  projects,
  initialRequests,
}: {
  asOf: string;
  role: string | null;
  clients: ClientOption[];
  projects: ProjectRef[];
  initialRequests: AuditRequestRow[];
}) {
  const [requests, setRequests] = useState<AuditRequestRow[]>(initialRequests);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: string; text: string } | null>(null);

  const [clientId, setClientId] = useState(clients[0]?.id ?? '');
  const [projectId, setProjectId] = useState('');
  const [fromParty, setFromParty] = useState('');
  const [requestText, setRequestText] = useState('');
  const [receivedOn, setReceivedOn] = useState(asOf);

  const isApprover = role === 'onshore_approver' || role === 'admin';
  const clientProjects = useMemo(() => projects.filter((p) => p.firmClientId === clientId), [projects, clientId]);

  async function refresh() {
    const res = await fetch('/api/audit-requests');
    const data = await res.json();
    if (res.ok) setRequests(data.auditRequests);
  }

  async function createRequest(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/audit-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firmClientId: clientId,
          projectId: projectId || null,
          fromParty,
          requestText,
          receivedOn,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Create failed' });
        return;
      }
      setFromParty('');
      setRequestText('');
      setBanner({ kind: 'ok', text: 'Logged. The ten-day clock is running.' });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function closeRequest(id: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/audit-requests/${id}/close`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Close failed' });
        return;
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function attachResponse(id: string) {
    const path = window.prompt('Response package path or reference (Storage path to the assembled package):');
    if (!path) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/audit-requests/${id}/attach-response`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ responsePath: path }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Attach failed' });
        return;
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {banner ? <div className={`banner ${banner.kind}`}>{banner.text}</div> : null}

      <div className="panel">
        <h2>Audit requests</h2>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>From</th>
                <th>Project</th>
                <th>Received</th>
                <th>Due</th>
                <th className="num">Days left</th>
                <th>Status</th>
                <th>Response</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => {
                const clock = auditClockStatus(r.dueOn ?? asOf, asOf, r.status === 'closed');
                return (
                  <tr key={r.id}>
                    <td>{r.fromParty}</td>
                    <td className="help">{r.projectName ?? r.firmClientName ?? ''}</td>
                    <td className="help">{r.receivedOn}</td>
                    <td className="help">{r.dueOn}</td>
                    <td className="num">{r.status === 'closed' ? '-' : clock.daysRemaining}</td>
                    <td>
                      <span className={`chip ${LEVEL_CHIP[clock.level]}`}>
                        {clock.level === 'overdue' ? `overdue ${clock.overdueDays}d` : clock.level.replace('_', ' ')}
                      </span>
                    </td>
                    <td>{r.responsePath ? <span className="chip ok">attached</span> : <span className="chip neutral">none</span>}</td>
                    <td>
                      {r.status === 'open' ? (
                        <span style={{ display: 'flex', gap: 6 }}>
                          <button className="btn sm" onClick={() => attachResponse(r.id)} disabled={busy}>
                            Attach
                          </button>
                          {isApprover ? (
                            <button className="btn sm" onClick={() => closeRequest(r.id)} disabled={busy}>
                              Close
                            </button>
                          ) : null}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={8} className="help">
                    No audit requests.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h2>Log a request</h2>
        <form className="row" onSubmit={createRequest}>
          <div className="field">
            <label>Client</label>
            <select
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value);
                setProjectId('');
              }}
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Project (optional)</label>
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">All / not specified</option>
              {clientProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>From party</label>
            <input value={fromParty} onChange={(e) => setFromParty(e.target.value)} required />
          </div>
          <div className="field" style={{ minWidth: 260 }}>
            <label>Request</label>
            <input value={requestText} onChange={(e) => setRequestText(e.target.value)} />
          </div>
          <div className="field">
            <label>Received on</label>
            <input type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} required />
          </div>
          <button className="btn primary" type="submit" disabled={busy || !clientId}>
            Log request
          </button>
        </form>
      </div>
    </>
  );
}
