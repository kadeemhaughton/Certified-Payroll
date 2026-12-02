'use client';

import { useMemo, useState } from 'react';
import { auditClockStatus, type AuditClockLevel } from '@/lib/compliance/audit-clock';
import { formatUSD } from '@/lib/money';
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

  const [draft, setDraft] = useState<{
    requestId: string;
    coverText: string;
    documentSet: { kind: string; label: string }[];
    missing: string[];
    aiRunId: string | null;
  } | null>(null);

  const [fringe, setFringe] = useState({ cost: '', hours: '', required: '' });
  const [fringeOut, setFringeOut] = useState<{ creditCents: number; shortfallCents: number } | null>(null);
  const [penalty, setPenalty] = useState({ workers: '', days: '' });
  const [penaltyOut, setPenaltyOut] = useState<{ dollars: number } | null>(null);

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

  async function draftResponse(id: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/ai/draft-audit-response', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ auditRequestId: id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Draft failed' });
        return;
      }
      setDraft({
        requestId: id,
        coverText: data.draft.coverText,
        documentSet: data.draft.documentSet,
        missing: data.draft.meta.missing,
        aiRunId: data.aiRunId ?? null,
      });
    } finally {
      setBusy(false);
    }
  }

  async function acceptDraft() {
    if (!draft) return;
    const path = window.prompt(
      'Storage path for the assembled response package:',
      `audit-response/${draft.requestId}.pdf`,
    );
    if (!path) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/audit-requests/${draft.requestId}/attach-response`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ responsePath: path, aiRunId: draft.aiRunId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Attach failed' });
        return;
      }
      setBanner({ kind: 'ok', text: 'Response attached and recorded in the audit log.' });
      setDraft(null);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function onFringe() {
    setBusy(true);
    try {
      const res = await fetch('/api/tools/fringe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          annualCost: parseFloat(fringe.cost) || 0,
          annualHours: parseFloat(fringe.hours) || 0,
          required: parseFloat(fringe.required) || 0,
        }),
      });
      const data = await res.json();
      if (res.ok) setFringeOut(data);
    } finally {
      setBusy(false);
    }
  }

  async function onPenalty() {
    setBusy(true);
    try {
      const res = await fetch('/api/tools/penalty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workers: parseInt(penalty.workers) || 0, days: parseInt(penalty.days) || 0 }),
      });
      const data = await res.json();
      if (res.ok) setPenaltyOut(data);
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
                          <button className="btn sm" onClick={() => draftResponse(r.id)} disabled={busy}>
                            Draft response
                          </button>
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

      {draft ? (
        <div className="panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <h2 style={{ margin: 0 }}>Drafted response</h2>
            <span className="chip neutral">Built-in · deterministic · no external model</span>
          </div>
          <p className="help">
            Nothing is sent. Review the cover note and enclosures, then accept to attach and record it. A person
            still signs and files.
          </p>
          <h3 style={{ margin: '8px 0 6px' }}>Cover note</h3>
          <pre style={{ whiteSpace: 'pre-wrap', padding: 12, borderRadius: 8, border: '1px solid var(--border, #8884)' }}>
            {draft.coverText}
          </pre>
          <h3 style={{ margin: '12px 0 6px' }}>Enclosures</h3>
          <ul>
            {draft.documentSet.map((d, i) => (
              <li key={i}>{d.label}</li>
            ))}
          </ul>
          {draft.missing.length ? (
            <p className="help">
              <b>Not available:</b> {draft.missing.join(', ')} (no certified payroll on file for those weeks; never
              fabricated).
            </p>
          ) : null}
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn primary" onClick={acceptDraft} disabled={busy}>
              Accept &amp; attach
            </button>
            <button className="btn" onClick={() => setDraft(null)} disabled={busy}>
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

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

      <div className="panel">
        <h2>Calculators</h2>
        <h3 style={{ margin: '8px 0 6px' }}>Fringe credit (Labor Code 1773.1, annualized)</h3>
        <p className="help" style={{ marginBottom: 8 }}>
          Annualized per Labor Code 1773.1 (as amended by AB 889): total employer contributions over total hours on
          public and private work, per worker. Confirm the method with counsel.
        </p>
        <div className="row">
          <div className="field">
            <label>Annual benefit cost ($)</label>
            <input value={fringe.cost} onChange={(e) => setFringe({ ...fringe, cost: e.target.value })} placeholder="12000" />
          </div>
          <div className="field">
            <label>Total annual hours (public + private)</label>
            <input value={fringe.hours} onChange={(e) => setFringe({ ...fringe, hours: e.target.value })} placeholder="2000" />
          </div>
          <div className="field">
            <label>Required fringe ($/hr)</label>
            <input value={fringe.required} onChange={(e) => setFringe({ ...fringe, required: e.target.value })} placeholder="28.00" />
          </div>
          <div className="field" style={{ alignSelf: 'flex-end' }}>
            <button className="btn" onClick={onFringe} disabled={busy}>
              Compute
            </button>
          </div>
        </div>
        {fringeOut ? (
          <p className="help">
            Hourly credit <b>{formatUSD(fringeOut.creditCents)}</b>.{' '}
            {fringeOut.shortfallCents > 0 ? (
              <>
                Cash in lieu owed <b style={{ color: 'var(--warn)' }}>{formatUSD(fringeOut.shortfallCents)}/hr</b> (
                {formatUSD(fringeOut.shortfallCents * 40)} on a 40-hour week).
              </>
            ) : (
              <>Fully covered by the benefit plan.</>
            )}
          </p>
        ) : null}

        <h3 style={{ margin: '14px 0 6px' }}>Late-record penalty exposure</h3>
        <div className="row">
          <div className="field">
            <label>Workers</label>
            <input value={penalty.workers} onChange={(e) => setPenalty({ ...penalty, workers: e.target.value })} placeholder="5" />
          </div>
          <div className="field">
            <label>Days late</label>
            <input value={penalty.days} onChange={(e) => setPenalty({ ...penalty, days: e.target.value })} placeholder="3" />
          </div>
          <div className="field" style={{ alignSelf: 'flex-end' }}>
            <button className="btn" onClick={onPenalty} disabled={busy}>
              Compute
            </button>
          </div>
        </div>
        {penaltyOut ? (
          <p className="help">
            Late-records exposure <b style={{ color: 'var(--crit)' }}>${penaltyOut.dollars.toLocaleString()}</b> ($100
            per worker per calendar day, Labor Code 1776). Separate from the 1775 underpayment penalty and the 1771.4
            e-filing penalty.
          </p>
        ) : null}
      </div>
    </>
  );
}
