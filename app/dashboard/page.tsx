import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, listAssignedClients } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const supabase = await createSupabaseServerClient();
  const session = await getSessionUser(supabase);
  if (!session) redirect('/login');

  const clients = await listAssignedClients(supabase);
  const [{ count: projectCount }, { count: openAudits }, { count: draftPayrolls }] = await Promise.all([
    supabase.from('projects').select('*', { count: 'exact', head: true }),
    supabase.from('audit_requests').select('*', { count: 'exact', head: true }).eq('status', 'open'),
    supabase.from('payrolls').select('*', { count: 'exact', head: true }).eq('status', 'draft'),
  ]);

  return (
    <>
      <h1>Dashboard</h1>
      <p className="sub">Public works compliance across the clients you are assigned to.</p>
      <div className="cardgrid">
        <div className="kpi">
          <div className="label">Assigned clients</div>
          <div className="value">{clients.length}</div>
          <div className="note">visible to you under RLS</div>
        </div>
        <div className="kpi">
          <div className="label">Projects</div>
          <div className="value">{projectCount ?? 0}</div>
          <div className="note">active and closeout</div>
        </div>
        <div className="kpi">
          <div className="label">Draft payrolls</div>
          <div className="value">{draftPayrolls ?? 0}</div>
          <div className="note">awaiting certification</div>
        </div>
        <div className="kpi">
          <div className="label">Open audit requests</div>
          <div className="value">{openAudits ?? 0}</div>
          <div className="note">Labor Code 1776 clock</div>
        </div>
      </div>

      <div className="panel" style={{ marginTop: 18 }}>
        <h2>Clients</h2>
        <table>
          <thead>
            <tr>
              <th>Client</th>
              <th>Type</th>
              <th>PWCR registration</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td className="help">{c.type ?? ''}</td>
                <td className="mono">{c.pwcr_number ?? ''}</td>
              </tr>
            ))}
            {clients.length === 0 ? (
              <tr>
                <td colSpan={3} className="help">
                  No clients assigned to your account.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
