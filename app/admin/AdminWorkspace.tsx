'use client';

import { useCallback, useEffect, useState } from 'react';

interface ClientOption {
  id: string;
  name: string;
}
interface AdminUser {
  id: string;
  email: string | null;
  fullName: string | null;
  role: 'offshore_preparer' | 'onshore_approver' | 'admin' | null;
  clientIds: string[];
  disabled: boolean;
}

const ROLES = ['offshore_preparer', 'onshore_approver', 'admin'] as const;
const ROLE_LABEL: Record<string, string> = {
  offshore_preparer: 'Preparer',
  onshore_approver: 'Approver',
  admin: 'Admin',
};

export function AdminWorkspace({ clients }: { clients: ClientOption[] }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: string; text: string } | null>(null);
  const [draft, setDraft] = useState<Record<string, { role: string; clientIds: Set<string> }>>({});

  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<string>('offshore_preparer');
  const [newClients, setNewClients] = useState<Set<string>>(new Set());

  const clientName = useCallback((id: string) => clients.find((c) => c.id === id)?.name ?? id, [clients]);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/users');
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Failed to load users' });
        return;
      }
      setUsers(data.users);
      const d: Record<string, { role: string; clientIds: Set<string> }> = {};
      for (const u of data.users as AdminUser[]) {
        d[u.id] = { role: u.role ?? 'offshore_preparer', clientIds: new Set(u.clientIds) };
      }
      setDraft(d);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function toggleClient(userId: string, clientId: string) {
    setDraft((prev) => {
      const next = { ...prev };
      const row = { role: next[userId].role, clientIds: new Set(next[userId].clientIds) };
      if (row.clientIds.has(clientId)) row.clientIds.delete(clientId);
      else row.clientIds.add(clientId);
      next[userId] = row;
      return next;
    });
  }

  async function saveUser(userId: string) {
    setBusy(true);
    setBanner(null);
    try {
      const row = draft[userId];
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: row.role, clientIds: [...row.clientIds] }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Save failed' });
        return;
      }
      setBanner({ kind: 'ok', text: 'Saved. The user sees the change on their next request.' });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function addUser(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newEmail, fullName: newName, role: newRole, clientIds: [...newClients] }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Create failed' });
        return;
      }
      setBanner({
        kind: 'ok',
        text: data.tempPassword
          ? `Created ${newEmail}. Temporary password: ${data.tempPassword} (hand off securely; shown once).`
          : `Created ${newEmail}.`,
      });
      setNewEmail('');
      setNewName('');
      setNewRole('offshore_preparer');
      setNewClients(new Set());
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {banner ? <div className={`banner ${banner.kind}`}>{banner.text}</div> : null}

      <div className="panel">
        <h2>Users</h2>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Email</th>
                <th>Name</th>
                <th>Role</th>
                <th>Assigned clients</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    {u.email}
                    {u.disabled ? <span className="chip crit" style={{ marginLeft: 6 }}>disabled</span> : null}
                  </td>
                  <td className="help">{u.fullName}</td>
                  <td>
                    <select
                      value={draft[u.id]?.role ?? 'offshore_preparer'}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, [u.id]: { role: e.target.value, clientIds: prev[u.id].clientIds } }))
                      }
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                      {clients.map((c) => (
                        <label key={c.id} className="help" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          <input
                            type="checkbox"
                            checked={draft[u.id]?.clientIds.has(c.id) ?? false}
                            onChange={() => toggleClient(u.id, c.id)}
                          />
                          {c.name}
                        </label>
                      ))}
                    </div>
                  </td>
                  <td>
                    <button className="btn sm" onClick={() => saveUser(u.id)} disabled={busy}>
                      Save
                    </button>
                  </td>
                </tr>
              ))}
              {users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="help">
                    {busy ? 'Loading...' : 'No users, or the service role is not configured.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h2>Add user</h2>
        <form className="row" onSubmit={addUser}>
          <div className="field">
            <label>Email</label>
            <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
          </div>
          <div className="field">
            <label>Full name</label>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div className="field">
            <label>Role</label>
            <select value={newRole} onChange={(e) => setNewRole(e.target.value)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ minWidth: 260 }}>
            <label>Clients</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {clients.map((c) => (
                <label key={c.id} className="help" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={newClients.has(c.id)}
                    onChange={() =>
                      setNewClients((prev) => {
                        const next = new Set(prev);
                        if (next.has(c.id)) next.delete(c.id);
                        else next.add(c.id);
                        return next;
                      })
                    }
                  />
                  {c.name}
                </label>
              ))}
            </div>
          </div>
          <button className="btn primary" type="submit" disabled={busy}>
            Create user
          </button>
        </form>
      </div>
    </>
  );
}
