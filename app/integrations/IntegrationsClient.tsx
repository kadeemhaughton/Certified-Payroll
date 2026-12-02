'use client';

import { useState } from 'react';
import type { ProjectRef } from '@/lib/db/queries';

interface ClientOption {
  id: string;
  name: string;
}
export interface ConnectionInfo {
  firmClientId: string;
  realmId: string | null;
  env: string;
  needsReauth: boolean;
}
export interface MappingInfo {
  firmClientId: string;
  projectId: string | null;
  jobWagesAccountRef: string;
  jobFringeAccountRef: string;
  wagesPayableAccountRef: string;
  fringePayableAccountRef: string;
  subCustomerRef: string;
  classRef: string;
}

const REF_FIELDS: { key: keyof MappingForm; label: string }[] = [
  { key: 'jobWagesAccountRef', label: '5110 job wages account' },
  { key: 'jobFringeAccountRef', label: '5120 job fringe account' },
  { key: 'wagesPayableAccountRef', label: '2110 wages payable account' },
  { key: 'fringePayableAccountRef', label: '2140 fringe payable account' },
  { key: 'subCustomerRef', label: 'Project sub-customer ref' },
  { key: 'classRef', label: 'Public Works class ref' },
];

type MappingForm = {
  jobWagesAccountRef: string;
  jobFringeAccountRef: string;
  wagesPayableAccountRef: string;
  fringePayableAccountRef: string;
  subCustomerRef: string;
  classRef: string;
};

const EMPTY: MappingForm = {
  jobWagesAccountRef: '',
  jobFringeAccountRef: '',
  wagesPayableAccountRef: '',
  fringePayableAccountRef: '',
  subCustomerRef: '',
  classRef: '',
};

export function IntegrationsClient({
  clients,
  projects,
  connections,
  mappings,
}: {
  clients: ClientOption[];
  projects: ProjectRef[];
  connections: ConnectionInfo[];
  mappings: MappingInfo[];
}) {
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: string; text: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<MappingForm>(EMPTY);

  const connByClient = new Map(connections.map((c) => [c.firmClientId, c]));
  const clientDefaultMapping = (clientId: string) =>
    mappings.find((m) => m.firmClientId === clientId && m.projectId === null);

  async function disconnect(clientId: string) {
    if (!window.confirm('Disconnect QuickBooks for this client? Tokens are revoked at Intuit.')) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/qbo/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Disconnect failed' });
        return;
      }
      setBanner({ kind: 'ok', text: 'Disconnected. Reload to refresh status.' });
    } finally {
      setBusy(false);
    }
  }

  function startEdit(clientId: string) {
    const existing = clientDefaultMapping(clientId);
    setForm(existing ? { ...existing } : EMPTY);
    setEditing(clientId);
  }

  async function saveMapping(clientId: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/qbo/mapping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firmClientId: clientId, projectId: null, ...form }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Save failed' });
        return;
      }
      setBanner({ kind: 'ok', text: 'Account mapping saved.' });
      setEditing(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <h2>QuickBooks Online</h2>
      <p className="help" style={{ marginBottom: 12 }}>
        Connect each client to the Intuit sandbox (or production once its keyset is set). Tokens are
        stored encrypted per client. Posting is gated to certified payrolls and is idempotent (one
        journal entry per payroll). Set the chart-of-accounts mapping so the weekly post can run.
      </p>
      {banner ? <div className={`banner ${banner.kind}`}>{banner.text}</div> : null}
      <table>
        <thead>
          <tr>
            <th>Client</th>
            <th>Status</th>
            <th>Realm</th>
            <th>Mapping</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {clients.map((c) => {
            const conn = connByClient.get(c.id);
            const hasMapping = Boolean(clientDefaultMapping(c.id));
            return (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td>
                  {conn ? (
                    conn.needsReauth ? (
                      <span className="chip crit">reconnect</span>
                    ) : (
                      <span className="chip ok">connected ({conn.env})</span>
                    )
                  ) : (
                    <span className="chip neutral">not connected</span>
                  )}
                </td>
                <td className="mono">{conn?.realmId ?? ''}</td>
                <td>{hasMapping ? <span className="chip ok">set</span> : <span className="chip neutral">none</span>}</td>
                <td>
                  <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <a className="btn sm" href={`/api/qbo/connect?clientId=${c.id}`}>
                      {conn ? 'Reconnect' : 'Connect'}
                    </a>
                    {conn ? (
                      <button className="btn sm" onClick={() => disconnect(c.id)} disabled={busy}>
                        Disconnect
                      </button>
                    ) : null}
                    <button className="btn sm" onClick={() => startEdit(c.id)} disabled={busy}>
                      Mapping
                    </button>
                  </span>
                </td>
              </tr>
            );
          })}
          {clients.length === 0 ? (
            <tr>
              <td colSpan={5} className="help">
                No clients assigned to your account.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      {editing ? (
        <div style={{ marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
          <h2>Account mapping, {clients.find((c) => c.id === editing)?.name}</h2>
          <p className="help" style={{ marginBottom: 10 }}>
            Live-company reference IDs from the connected QuickBooks company (default mapping for the
            client). Sandbox IDs are not valid in production.
          </p>
          <div className="row">
            {REF_FIELDS.map((f) => (
              <div className="field" key={f.key}>
                <label>{f.label}</label>
                <input value={form[f.key]} onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))} />
              </div>
            ))}
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={() => saveMapping(editing)} disabled={busy}>
              Save mapping
            </button>
            <button className="btn" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <p className="help" style={{ marginTop: 12 }}>
        Connecting requires INTUIT_CLIENT_ID, INTUIT_CLIENT_SECRET, INTUIT_REDIRECT_URI, and
        ENCRYPTION_KEY. The weekly post runs from a certified payroll; posting to the GL is restricted
        to the onshore approver.
      </p>
    </div>
  );
}
