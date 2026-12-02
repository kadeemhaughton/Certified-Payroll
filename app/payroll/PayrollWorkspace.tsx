'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatUSD, formatHours } from '@/lib/money';
import type { PayrollComputed, ValidationFlag } from '@/lib/engine';
import type { PayrollWorkspaceData } from '@/lib/db/queries';

export interface PayrollNode {
  id: string;
  number: number;
  weekEnding: string;
  status: string;
}
export interface ProjectNode {
  id: string;
  name: string;
  payrolls: PayrollNode[];
}
export interface ClientNode {
  id: string;
  name: string;
  pwcr: string | null;
  projects: ProjectNode[];
}

interface EditableLine {
  id: string;
  workerName: string;
  classification: string;
  days: number[];
  ssnLast4: string;
  apprentice: boolean;
  baseRate: number;
  fringeRate: number;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const STATUS_STEPS: { key: string; label: string }[] = [
  { key: 'draft', label: 'Prepared' },
  { key: 'certified', label: 'Certified' },
  { key: 'lcp_review', label: 'LCPtracker review' },
  { key: 'filed', label: 'DIR eCPR filed' },
];

function statusRank(status: string): number {
  const i = STATUS_STEPS.findIndex((s) => s.key === status);
  return i < 0 ? 0 : i;
}

export function PayrollWorkspace({
  clients,
  role,
  initialView,
}: {
  clients: ClientNode[];
  role: string | null;
  initialView: PayrollWorkspaceData | null;
}) {
  const [clientId, setClientId] = useState<string>(clients[0]?.id ?? '');
  const client = useMemo(() => clients.find((c) => c.id === clientId), [clients, clientId]);
  const [projectId, setProjectId] = useState<string>(clients[0]?.projects[0]?.id ?? '');
  const project = useMemo(() => client?.projects.find((p) => p.id === projectId), [client, projectId]);
  const initialPayrollId = clients[0]?.projects[0]?.payrolls[0]?.id ?? '';
  const [payrollId, setPayrollId] = useState<string>(initialPayrollId);
  // When the server already rendered the first payroll's data, seed state from it
  // and skip the initial client fetch (which would otherwise fail if the browser
  // does not carry the session on XHR requests).
  const hydrated = initialView && initialView.payroll.id === initialPayrollId ? initialView : null;

  const [lines, setLines] = useState<EditableLine[]>(hydrated ? hydrated.lines : []);
  const [status, setStatus] = useState<string>(hydrated ? hydrated.payroll.status : 'draft');
  const [canCertify, setCanCertify] = useState(hydrated ? hydrated.canCertify : false);
  const [computed, setComputed] = useState<PayrollComputed | null>(hydrated ? hydrated.certifiedSnapshot : null);
  const [flags, setFlags] = useState<ValidationFlag[]>([]);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: string; text: string } | null>(null);
  const [je, setJe] = useState<{ balanced: boolean; totals: { debitCents: number; creditCents: number }; lines: unknown } | null>(null);

  // Phase 3 assistant: built-in deterministic helpers (no external model, no key).
  const [explain, setExplain] = useState<{ flag: string; explanation: string; suggested_fix: string }[] | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  // Add-worker form (classify Suggest pre-fills the classification).
  const [awName, setAwName] = useState('');
  const [awDesc, setAwDesc] = useState('');
  const [awClass, setAwClass] = useState('');
  const [awSsn, setAwSsn] = useState('');
  const [suggestNote, setSuggestNote] = useState<string | null>(null);
  const [tsText, setTsText] = useState('');
  const [tsResult, setTsResult] = useState<{
    rows: { name: string; classification: string | null; hours_by_day: number[]; confidence: number; _issues?: string[] }[];
    meta: { needsReview: boolean; lowConfidenceCount: number; parsedBy: string };
    note?: string;
  } | null>(null);

  const [reviewState, setReviewState] = useState<string>(hydrated ? (hydrated.payroll.reviewState ?? 'preparing') : 'preparing');
  const [reviewNote, setReviewNote] = useState<string | null>(hydrated ? hydrated.payroll.reviewNote : null);
  const [canSubmit, setCanSubmit] = useState(hydrated ? hydrated.canSubmit : false);
  const [canRequestChanges, setCanRequestChanges] = useState(hydrated ? hydrated.canRequestChanges : false);

  const certified = status !== 'draft';
  // Only a draft that is genuinely awaiting approval is "submitted"; a certified
  // or filed payroll leaves review_state dangling at 'submitted', which must not
  // show the awaiting-approval banner or re-lock the (already frozen) inputs.
  const submitted = status === 'draft' && reviewState === 'submitted';

  const loadPayroll = useCallback(async (id: string) => {
    setBusy(true);
    setBanner(null);
    setComputed(null);
    setFlags([]);
    setJe(null);
    // Scope the assistant state to the payroll it was generated for, so a preview
    // parsed for one payroll can never be imported into another.
    setExplain(null);
    setTsResult(null);
    setTsText('');
    setSuggestNote(null);
    setAwName('');
    setAwDesc('');
    setAwClass('');
    setAwSsn('');
    try {
      const res = await fetch(`/api/payroll/${id}`);
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          kind: 'crit',
          text:
            res.status === 401
              ? 'Your session expired. Reload the page or sign in again.'
              : (data.error ?? 'Failed to load payroll'),
        });
        setLines([]);
        return;
      }
      setLines(data.lines);
      setStatus(data.payroll.status);
      setReviewState(data.payroll.reviewState ?? 'preparing');
      setReviewNote(data.payroll.reviewNote ?? null);
      setCanCertify(data.canCertify);
      setCanSubmit(data.canSubmit);
      setCanRequestChanges(data.canRequestChanges);
      if (data.certifiedSnapshot) setComputed(data.certifiedSnapshot as PayrollComputed);
    } finally {
      setBusy(false);
    }
  }, []);

  // The initial payroll is hydrated from the server render, so skip its first
  // client fetch; every subsequent payroll switch loads over the API as usual.
  const skipFirstLoadRef = useRef<string | null>(hydrated ? initialPayrollId : null);
  useEffect(() => {
    if (!payrollId) return;
    if (skipFirstLoadRef.current === payrollId) {
      skipFirstLoadRef.current = null;
      return;
    }
    loadPayroll(payrollId);
  }, [payrollId, loadPayroll]);

  function onClientChange(id: string) {
    setClientId(id);
    const c = clients.find((x) => x.id === id);
    const p = c?.projects[0];
    setProjectId(p?.id ?? '');
    setPayrollId(p?.payrolls[0]?.id ?? '');
  }
  function onProjectChange(id: string) {
    setProjectId(id);
    const p = client?.projects.find((x) => x.id === id);
    setPayrollId(p?.payrolls[0]?.id ?? '');
  }

  function setDay(lineIdx: number, dayIdx: number, value: string) {
    setLines((prev) => {
      const next = prev.map((l) => ({ ...l, days: [...l.days] }));
      const v = Math.max(0, Math.min(16, Number(value) || 0));
      next[lineIdx].days[dayIdx] = v;
      return next;
    });
  }

  async function onValidate() {
    if (!payrollId) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/payroll/${payrollId}/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          certified || submitted ? {} : { lines: lines.map((l) => ({ id: l.id, days: l.days })) },
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Validation failed' });
        return;
      }
      setComputed(data.computed as PayrollComputed);
      setFlags(data.flags as ValidationFlag[]);
      const warns = (data.flags as ValidationFlag[]).filter((f) => f.level === 'warn' || f.level === 'crit');
      setBanner({
        kind: warns.length ? 'warn' : 'ok',
        text: warns.length
          ? `Validated with ${warns.length} item${warns.length === 1 ? '' : 's'} to confirm before certifying.`
          : 'Validated. All checks clear.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function onCertify() {
    if (!payrollId) return;
    if (!confirm('Certify this payroll under penalty of perjury? This snapshots the figures and cannot be undone.')) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/payroll/${payrollId}/certify`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Certification failed' });
        return;
      }
      setComputed(data.computed as PayrollComputed);
      setStatus('certified');
      setCanCertify(false);
      setBanner({ kind: 'ok', text: 'Certified. The figures are now locked and recorded in the audit log.' });
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit() {
    if (!payrollId) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/payroll/${payrollId}/submit`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Submit failed' });
        return;
      }
      setBanner({ kind: 'ok', text: 'Submitted for approver review.' });
      await loadPayroll(payrollId);
    } finally {
      setBusy(false);
    }
  }

  async function onRequestChanges() {
    if (!payrollId) return;
    const note = window.prompt('What changes are needed? (sent to the preparer)') ?? '';
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/payroll/${payrollId}/request-changes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Request changes failed' });
        return;
      }
      setBanner({ kind: 'warn', text: 'Sent back to the preparer.' });
      await loadPayroll(payrollId);
    } finally {
      setBusy(false);
    }
  }

  async function onExport(kind: 'lcptracker' | 'ecpr' | 'wh347') {
    if (!payrollId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/exports/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payrollId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Export failed' });
        return;
      }
      const blob = new Blob([data.content], { type: data.contentType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data.filename;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({
        kind: 'ok',
        text: `Generated ${data.filename} from the ${data.source === 'snapshot' ? 'certified snapshot' : 'current draft'} (gross ${formatUSD(data.grossCents)}).`,
      });
    } finally {
      setBusy(false);
    }
  }

  async function onJePreview() {
    if (!payrollId) return;
    setBusy(true);
    try {
      const res = await fetch('/api/qbo/post-journal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payrollId,
          dryRun: true,
          mapping: {
            jobWagesAccountRef: '5110',
            jobFringeAccountRef: '5120',
            wagesPayableAccountRef: '2110',
            fringePayableAccountRef: '2140',
            subCustomerRef: 'project',
            classRef: 'public-works',
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Journal entry preview failed' });
        return;
      }
      setJe({ balanced: data.balanced, totals: data.totals, lines: data.journalEntry.Line });
    } finally {
      setBusy(false);
    }
  }

  async function onExplain() {
    if (!payrollId) return;
    setAiBusy(true);
    try {
      const res = await fetch('/api/ai/explain-validation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payrollId }),
      });
      const data = await res.json();
      if (res.ok) setExplain(data.entries);
    } finally {
      setAiBusy(false);
    }
  }

  async function onSuggest() {
    if (!payrollId || !awDesc.trim()) return;
    setAiBusy(true);
    setSuggestNote(null);
    try {
      const res = await fetch('/api/ai/classify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: awDesc, payrollId }),
      });
      const data = await res.json();
      if (res.ok && data.classification) {
        setAwClass(data.classification);
        setSuggestNote(
          `Suggested ${data.classification} (${Math.round((data.confidence ?? 0) * 100)}% confidence${data.determination_id ? ', determination on file' : ', no determination for this county yet'}). Confirm before adding.`,
        );
      } else {
        setSuggestNote(data.rationale ?? 'No suggestion; enter the classification manually.');
      }
    } finally {
      setAiBusy(false);
    }
  }

  async function onAddWorker() {
    if (!payrollId || !awName.trim() || !awClass.trim()) return;
    setAiBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/payroll/${payrollId}/lines`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: awName, classification: awClass, ssnLast4: awSsn }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Could not add the worker' });
        return;
      }
      setBanner({
        kind: data.determinationResolved ? 'ok' : 'warn',
        text: data.determinationResolved
          ? `${awName} added. Validate to compute pay.`
          : `${awName} added, but no determination matched "${awClass}" for this county; pay stays zero until the classification matches a wage rate.`,
      });
      setAwName('');
      setAwDesc('');
      setAwClass('');
      setAwSsn('');
      setSuggestNote(null);
      await loadPayroll(payrollId);
    } finally {
      setAiBusy(false);
    }
  }

  async function onImport() {
    if (!payrollId || !tsResult || tsResult.rows.length === 0) return;
    setAiBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/payroll/${payrollId}/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: tsResult.rows.map((r) => ({
            name: r.name,
            classification: r.classification,
            hours_by_day: r.hours_by_day,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Import failed' });
        return;
      }
      const failed = (data.failed ?? []).length;
      setBanner({
        kind: failed ? 'warn' : 'ok',
        text: `Imported ${data.created} worker${data.created === 1 ? '' : 's'}${failed ? `, ${failed} skipped` : ''}. Validate to compute pay.`,
      });
      setTsResult(null);
      setTsText('');
      await loadPayroll(payrollId);
    } finally {
      setAiBusy(false);
    }
  }

  async function onPreviewTimesheet() {
    if (!client || !tsText.trim()) return;
    setAiBusy(true);
    try {
      const res = await fetch('/api/ai/ingest-timesheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: tsText, firmClientId: client.id }),
      });
      const data = await res.json();
      if (res.ok) setTsResult(data);
    } finally {
      setAiBusy(false);
    }
  }

  async function onAdvance(target: 'lcp_review' | 'filed') {
    if (!payrollId) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/payroll/${payrollId}/advance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Could not advance filing status' });
        return;
      }
      setStatus(target);
      setBanner({
        kind: 'ok',
        text: target === 'lcp_review' ? 'Marked approved in LCPtracker.' : 'Marked filed with DIR eCPR.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function onAddProject() {
    if (!client) return;
    const name = window.prompt(`New project name for ${client.name}:`)?.trim();
    if (!name) return;
    const county = window.prompt('County (optional):')?.trim() || undefined;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firmClientId: client.id, name, county }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: 'crit', text: data.error ?? 'Could not create the project' });
        return;
      }
      window.location.reload();
    } finally {
      setBusy(false);
    }
  }

  const rank = statusRank(status);

  return (
    <>
      <div className="panel">
        <div className="row">
          <div className="field">
            <label>Client</label>
            <select value={clientId} onChange={(e) => onClientChange(e.target.value)}>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Project</label>
            <select value={projectId} onChange={(e) => onProjectChange(e.target.value)}>
              {client?.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Payroll</label>
            <select value={payrollId} onChange={(e) => setPayrollId(e.target.value)}>
              {project?.payrolls.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  No. {pr.number}, week ending {pr.weekEnding} ({pr.status})
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ alignSelf: 'flex-end' }}>
            <button className="btn sm" onClick={onAddProject} disabled={busy || !client}>
              New project
            </button>
          </div>
        </div>
      </div>

      {clients.length === 0 ? (
        <div className="panel">
          <p className="help">
            No clients are assigned to your account. An administrator assigns clients; a user sees
            only their assigned clients.
          </p>
        </div>
      ) : null}

      {payrollId ? (
        <>
          <div className="panel">
            <div className="stepper">
              {STATUS_STEPS.map((s, i) => {
                const isLast = i === STATUS_STEPS.length - 1;
                // Complete when the payroll has moved past this step, or it is the
                // terminal step and the payroll has reached it (so "filed" shows a
                // check, not a perpetually-active dot).
                const complete = i < rank || (i === rank && isLast);
                const active = i === rank && !isLast;
                return (
                  <span key={s.key} style={{ display: 'contents' }}>
                    <span className={`step ${complete ? 'done' : active ? 'active' : ''}`}>
                      <span className="dot">{complete ? '✓' : i + 1}</span>
                      <span>{s.label}</span>
                    </span>
                    {!isLast ? <span className={`stepbar ${i < rank ? 'done' : ''}`} /> : null}
                  </span>
                );
              })}
            </div>

            {reviewState === 'changes_requested' && reviewNote ? (
              <div className="banner warn">Changes requested by the approver: {reviewNote}</div>
            ) : null}
            {submitted ? (
              <div className="banner info">Submitted for approver review. Hours are locked until the approver acts.</div>
            ) : null}
            {banner ? <div className={`banner ${banner.kind}`}>{banner.text}</div> : null}

            <h2>Hours</h2>
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Worker</th>
                    <th>Classification</th>
                    {DAYS.map((d) => (
                      <th key={d} className="num">
                        {d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={l.id}>
                      <td>
                        {l.workerName}
                        {l.apprentice ? <span className="chip neutral" style={{ marginLeft: 6 }}>apprentice</span> : null}
                      </td>
                      <td className="help">{l.classification}</td>
                      {l.days.map((h, d) => (
                        <td key={d} className="num">
                          <input
                            type="number"
                            min={0}
                            max={16}
                            step={0.5}
                            value={h}
                            disabled={certified || submitted || busy}
                            onChange={(e) => setDay(i, d, e.target.value)}
                            aria-label={`${l.workerName} ${DAYS[d]}`}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="help">
                        No lines on this payroll.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="row" style={{ marginTop: 14 }}>
              <button className="btn primary" onClick={onValidate} disabled={busy || certified || lines.length === 0}>
                {certified ? 'Certified (locked)' : submitted ? 'Validate' : 'Save and validate'}
              </button>
              {canSubmit ? (
                <button className="btn" onClick={onSubmit} disabled={busy}>
                  Submit for approval
                </button>
              ) : null}
              {canRequestChanges ? (
                <button className="btn" onClick={onRequestChanges} disabled={busy}>
                  Request changes
                </button>
              ) : null}
              {canCertify ? (
                <button className="btn" onClick={onCertify} disabled={busy || !computed}>
                  Certify payroll
                </button>
              ) : null}
              {(role === 'onshore_approver' || role === 'admin') && status === 'certified' ? (
                <button className="btn" onClick={() => onAdvance('lcp_review')} disabled={busy}>
                  Mark LCPtracker-approved
                </button>
              ) : null}
              {(role === 'onshore_approver' || role === 'admin') && status === 'lcp_review' ? (
                <button className="btn" onClick={() => onAdvance('filed')} disabled={busy}>
                  Mark filed (DIR eCPR)
                </button>
              ) : null}
              {!certified && !canSubmit && !canRequestChanges && !canCertify ? (
                <span className="help">
                  {submitted ? 'Submitted and waiting for an approver.' : 'Validate, then submit for approval.'}
                </span>
              ) : null}
            </div>
          </div>

          {flags.length ? (
            <div className="panel">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <h2 style={{ margin: 0 }}>Compliance checks</h2>
                <button className="btn sm" onClick={onExplain} disabled={aiBusy}>
                  Explain the flags
                </button>
              </div>
              {flags.map((f, i) => (
                <div className="vitem" key={i}>
                  <span className={`vmark ${f.level}`}>
                    {f.level === 'warn' ? '!' : f.level === 'info' ? 'i' : f.level === 'crit' ? '!' : '✓'}
                  </span>
                  <span>{f.message}</span>
                </div>
              ))}
              {explain ? (
                <div style={{ marginTop: 12 }}>
                  <h3 style={{ margin: '0 0 6px' }}>Explanations and suggested fixes</h3>
                  {explain.map((e, i) => (
                    <div key={i} style={{ marginBottom: 8 }}>
                      <div className="help">{e.explanation}</div>
                      <div>
                        <b>Suggested fix:</b> {e.suggested_fix}
                      </div>
                    </div>
                  ))}
                  <p className="help">Built-in explanation, deterministic, no external model.</p>
                </div>
              ) : null}
            </div>
          ) : null}

          {!certified && !submitted ? (
            <div className="panel">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <h2 style={{ margin: 0 }}>Add workers</h2>
                <span className="chip neutral">Built-in · deterministic · no external model</span>
              </div>
              <p className="help" style={{ marginBottom: 10 }}>
                A classification suggestion is a draft; the rate is resolved from the determination in force, and the
                engine computes pay only after you validate.
              </p>

              <h3 style={{ margin: '8px 0 6px' }}>Add a worker</h3>
              <div className="row">
                <div className="field">
                  <label>Worker name</label>
                  <input value={awName} onChange={(e) => setAwName(e.target.value)} placeholder="e.g. M. Delgado" />
                </div>
                <div className="field" style={{ minWidth: 220 }}>
                  <label>Describe the work (optional)</label>
                  <input value={awDesc} onChange={(e) => setAwDesc(e.target.value)} placeholder="e.g. framing and formwork" />
                </div>
                <div className="field" style={{ alignSelf: 'flex-end' }}>
                  <button className="btn sm secondary" onClick={onSuggest} disabled={aiBusy || !awDesc.trim()}>
                    Suggest classification
                  </button>
                </div>
              </div>
              <div className="row">
                <div className="field" style={{ minWidth: 240 }}>
                  <label>Classification</label>
                  <input value={awClass} onChange={(e) => setAwClass(e.target.value)} placeholder="e.g. Carpenter (Journeyman)" />
                </div>
                <div className="field">
                  <label>SSN last 4 (optional)</label>
                  <input value={awSsn} onChange={(e) => setAwSsn(e.target.value)} maxLength={4} placeholder="1234" />
                </div>
                <div className="field" style={{ alignSelf: 'flex-end' }}>
                  <button className="btn" onClick={onAddWorker} disabled={aiBusy || !awName.trim() || !awClass.trim()}>
                    Add to payroll
                  </button>
                </div>
              </div>
              {suggestNote ? <p className="help">{suggestNote}</p> : null}

              <h3 style={{ margin: '14px 0 6px' }}>Import a timesheet</h3>
              <p className="help" style={{ marginBottom: 6 }}>
                Paste CSV or TSV with a header row (Name, Classification, Mon..Sun). Preview, then import; nothing is
                added until you confirm.
              </p>
              <textarea
                value={tsText}
                onChange={(e) => setTsText(e.target.value)}
                rows={4}
                style={{ width: '100%', fontFamily: 'monospace' }}
                placeholder={'Name,Classification,Mon,Tue,Wed,Thu,Fri,Sat,Sun\nJ. Okafor,Electrician,8,8,9,8,8,0,0'}
              />
              <div className="row" style={{ marginTop: 6 }}>
                <button className="btn" onClick={onPreviewTimesheet} disabled={aiBusy || !tsText.trim()}>
                  Preview rows
                </button>
                {tsResult && tsResult.rows.length > 0 ? (
                  <button className="btn primary" onClick={onImport} disabled={aiBusy}>
                    Import {tsResult.rows.length} to payroll
                  </button>
                ) : null}
              </div>
              {tsResult ? (
                tsResult.rows.length ? (
                  <div style={{ overflowX: 'auto', marginTop: 10 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th>Classification</th>
                          {DAYS.map((d) => (
                            <th key={d} className="num">
                              {d}
                            </th>
                          ))}
                          <th>Confidence</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tsResult.rows.map((r, i) => (
                          <tr key={i}>
                            <td>{r.name}</td>
                            <td className="help">{r.classification ?? '—'}</td>
                            {r.hours_by_day.map((h, di) => (
                              <td key={di} className="num">
                                {formatHours(h)}
                              </td>
                            ))}
                            <td>
                              <span className={`chip ${r.confidence < 0.8 ? 'warn' : 'ok'}`}>
                                {Math.round(r.confidence * 100)}%
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="help" style={{ marginTop: 6 }}>
                      Parsed by {tsResult.meta.parsedBy}.{' '}
                      {tsResult.meta.needsReview ? 'Some rows need review before import.' : 'All rows look clean.'}
                    </p>
                  </div>
                ) : (
                  <p className="help" style={{ marginTop: 8 }}>
                    {tsResult.note ?? 'No rows parsed. Check the header row and columns.'}
                  </p>
                )
              ) : null}
            </div>
          ) : null}

          {computed ? <Cpr computed={computed} certified={certified} /> : null}

          {computed ? (
            <div className="panel">
              <h2>File and export</h2>
              <p className="help" style={{ marginBottom: 12 }}>
                Each export derives from the {certified ? 'certified snapshot' : 'current draft figures'}. Column
                totals and gross wages tie out to the CPR to the penny.
              </p>
              <div className="row">
                <button className="btn" onClick={() => onExport('lcptracker')} disabled={busy}>
                  LCPtracker CSV
                </button>
                <button className="btn" onClick={() => onExport('ecpr')} disabled={busy}>
                  DIR eCPR XML
                </button>
                <button className="btn" onClick={() => onExport('wh347')} disabled={busy}>
                  WH-347
                </button>
                <button className="btn" onClick={onJePreview} disabled={busy}>
                  QuickBooks journal entry
                </button>
              </div>
              {je ? <JournalEntry je={je} /> : null}
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function Cpr({ computed, certified }: { computed: PayrollComputed; certified: boolean }) {
  const t = computed.totals;
  return (
    <div className="panel">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Certified payroll report</h2>
        {certified ? <span className="certified-stamp">Certified</span> : <span className="chip neutral">Draft preview</span>}
      </div>
      <div style={{ overflowX: 'auto', marginTop: 12 }}>
        <table>
          <thead>
            <tr>
              <th>Worker</th>
              <th>Classification</th>
              <th className="num">ST</th>
              <th className="num">OT</th>
              <th className="num">DT</th>
              <th className="num">Base</th>
              <th className="num">OT rate</th>
              <th className="num">Reg pay</th>
              <th className="num">OT pay</th>
              <th className="num">DT pay</th>
              <th className="num">Fringe</th>
              <th className="num">Gross</th>
            </tr>
          </thead>
          <tbody>
            {computed.lines.map((l, i) => (
              <tr key={i}>
                <td>{l.workerName}</td>
                <td className="help">{l.classification}</td>
                <td className="num">{formatHours(l.st)}</td>
                <td className="num">{formatHours(l.ot)}</td>
                <td className="num">{formatHours(l.dt)}</td>
                <td className="num">{formatUSD(l.baseRateCents)}</td>
                <td className="num">{formatUSD(l.otRateCents)}</td>
                <td className="num">{formatUSD(l.regPayCents)}</td>
                <td className="num">{formatUSD(l.otPayCents)}</td>
                <td className="num">{formatUSD(l.dtPayCents)}</td>
                <td className="num">{formatUSD(l.fringePayCents)}</td>
                <td className="num">
                  <b>{formatUSD(l.grossCents)}</b>
                </td>
              </tr>
            ))}
            <tr className="totals">
              <td colSpan={2}>Totals</td>
              <td className="num">{formatHours(t.stHours)}</td>
              <td className="num">{formatHours(t.otHours)}</td>
              <td className="num">{formatHours(t.dtHours)}</td>
              <td className="num" colSpan={2}></td>
              <td className="num">{formatUSD(t.regPayCents)}</td>
              <td className="num">{formatUSD(t.otPayCents)}</td>
              <td className="num">{formatUSD(t.dtPayCents)}</td>
              <td className="num">{formatUSD(t.fringePayCents)}</td>
              <td className="num">{formatUSD(t.grossCents)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {t.dailyDeltaCents > 0 ? (
        <p className="help" style={{ marginTop: 10 }}>
          Daily overtime rule protected {formatUSD(t.dailyDeltaCents)} this week versus a weekly-only
          overtime calculation.
        </p>
      ) : null}
    </div>
  );
}

function JournalEntry({
  je,
}: {
  je: { balanced: boolean; totals: { debitCents: number; creditCents: number }; lines: unknown };
}) {
  const lines = je.lines as {
    Amount: number;
    Description?: string;
    JournalEntryLineDetail: { PostingType: string; AccountRef: { value: string }; ClassRef: { value: string }; Entity: { EntityRef: { value: string } } };
  }[];
  return (
    <div style={{ marginTop: 14 }}>
      <table>
        <thead>
          <tr>
            <th>Account</th>
            <th>Sub-customer</th>
            <th>Class</th>
            <th className="num">Debit</th>
            <th className="num">Credit</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td className="mono">
                {l.JournalEntryLineDetail.AccountRef.value} {l.Description}
              </td>
              <td className="mono">{l.JournalEntryLineDetail.Entity.EntityRef.value}</td>
              <td className="mono">{l.JournalEntryLineDetail.ClassRef.value}</td>
              <td className="num">
                {l.JournalEntryLineDetail.PostingType === 'Debit' ? `$${l.Amount.toFixed(2)}` : ''}
              </td>
              <td className="num">
                {l.JournalEntryLineDetail.PostingType === 'Credit' ? `$${l.Amount.toFixed(2)}` : ''}
              </td>
            </tr>
          ))}
          <tr className="totals">
            <td colSpan={3}>{je.balanced ? 'Balanced' : 'NOT BALANCED'}</td>
            <td className="num">${(je.totals.debitCents / 100).toFixed(2)}</td>
            <td className="num">${(je.totals.creditCents / 100).toFixed(2)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
