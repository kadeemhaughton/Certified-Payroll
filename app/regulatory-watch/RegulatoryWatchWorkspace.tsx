'use client';

import { useState } from 'react';
import { formatUSD } from '@/lib/money';
import type { WatchFlagRow } from '@/lib/db/queries';

const CENTS_FIELDS = new Set(['baseRateCents', 'fringeRateCents']);

function renderDiff(diff: unknown): string {
  if (!diff || typeof diff !== 'object') return 'no detail';
  const parts: string[] = [];
  for (const [key, value] of Object.entries(diff as Record<string, { from: unknown; to: unknown }>)) {
    if (value && typeof value === 'object' && 'from' in value && 'to' in value) {
      if (CENTS_FIELDS.has(key)) {
        const from = value.from == null ? 'none' : formatUSD(Number(value.from));
        const to = value.to == null ? 'none' : formatUSD(Number(value.to));
        parts.push(`${key}: ${from} -> ${to}`);
      } else {
        parts.push(`${key}: ${JSON.stringify(value.from)} -> ${JSON.stringify(value.to)}`);
      }
    }
  }
  return parts.join('; ') || 'no detail';
}

export function RegulatoryWatchWorkspace({
  role,
  initialFlags,
}: {
  role: string | null;
  initialFlags: WatchFlagRow[];
}) {
  const [flags, setFlags] = useState<WatchFlagRow[]>(initialFlags);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: string; text: string } | null>(null);
  const isApprover = role === 'onshore_approver' || role === 'admin';

  async function refresh() {
    const res = await fetch('/api/regulatory-watch/flags');
    const data = await res.json();
    if (res.ok) setFlags(data.flags);
  }

  async function approve(id: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/regulatory-watch/flags/${id}/approve`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Approve failed' });
        return;
      }
      const n = (data.revalidation ?? []).length;
      setBanner({
        kind: 'ok',
        text:
          n > 0
            ? `Approved and now in force. ${n} open draft payroll line${n === 1 ? '' : 's'} flagged for re-review.`
            : 'Approved and now in force. No open draft payrolls were affected.',
      });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function reject(id: string) {
    const reason = window.prompt('Reason for rejecting this determination change?') ?? '';
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/regulatory-watch/flags/${id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Reject failed' });
        return;
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const pending = flags.filter((f) => f.status === 'pending');
  const resolved = flags.filter((f) => f.status !== 'pending');

  return (
    <>
      {banner ? <div className={`banner ${banner.kind}`}>{banner.text}</div> : null}

      <div className="panel">
        <h2>Pending review ({pending.length})</h2>
        {pending.length === 0 ? (
          <p className="help">
            No pending changes. The regulatory-watch job raises a flag here when a DIR or SAM
            determination changes; a parse-shape alert appears if a source changed format.
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Source</th>
                  <th>County</th>
                  <th>Classification</th>
                  <th className="num">Proposed base</th>
                  <th className="num">Proposed fringe</th>
                  <th>Effective</th>
                  <th>Change</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {pending.map((f) => (
                  <tr key={f.id}>
                    <td className="help">
                      {f.sourceUrl ? (
                        <a href={f.sourceUrl} target="_blank" rel="noreferrer">
                          {f.provider?.toUpperCase()}
                        </a>
                      ) : (
                        f.provider?.toUpperCase()
                      )}
                    </td>
                    <td className="help">{f.county}</td>
                    <td>{f.classification}</td>
                    <td className="num">{f.proposedBaseRateCents == null ? '-' : formatUSD(f.proposedBaseRateCents)}</td>
                    <td className="num">{f.proposedFringeRateCents == null ? '-' : formatUSD(f.proposedFringeRateCents)}</td>
                    <td className="help">{f.proposedEffectiveOn}</td>
                    <td className="help">{renderDiff(f.diff)}</td>
                    <td>
                      {isApprover ? (
                        <span style={{ display: 'flex', gap: 6 }}>
                          <button className="btn sm primary" onClick={() => approve(f.id)} disabled={busy}>
                            Approve
                          </button>
                          <button className="btn sm" onClick={() => reject(f.id)} disabled={busy}>
                            Reject
                          </button>
                        </span>
                      ) : (
                        <span className="help">approver only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {resolved.length > 0 ? (
        <div className="panel">
          <h2>Recently reviewed</h2>
          <table>
            <thead>
              <tr>
                <th>Status</th>
                <th>County</th>
                <th>Classification</th>
                <th>Effective</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {resolved.slice(0, 50).map((f) => (
                <tr key={f.id}>
                  <td>
                    <span className={`chip ${f.status === 'approved' ? 'ok' : 'neutral'}`}>{f.status}</span>
                  </td>
                  <td className="help">{f.county}</td>
                  <td>{f.classification}</td>
                  <td className="help">{f.proposedEffectiveOn}</td>
                  <td className="help">{f.rejectReason ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}
