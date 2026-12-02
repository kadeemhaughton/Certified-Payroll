import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, listAssignedClients } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string }>;
}) {
  const supabase = await createSupabaseServerClient();
  const session = await getSessionUser(supabase);
  if (!session) redirect('/login');
  const { connected } = await searchParams;

  const clients = await listAssignedClients(supabase);
  const { data: conns } = await supabase.from('qbo_connections').select('firm_client_id, realm_id, updated_at');
  const byClient = new Map((conns ?? []).map((c) => [c.firm_client_id, c]));

  return (
    <>
      <h1>Integrations</h1>
      <p className="sub">QuickBooks Online job costing. The weekly journal entry derives from the certified payroll.</p>

      {connected ? <div className="banner ok">QuickBooks connection saved.</div> : null}

      <div className="panel">
        <h2>QuickBooks Online</h2>
        <p className="help" style={{ marginBottom: 12 }}>
          Connect each client to the Intuit sandbox. Tokens are stored encrypted (AES-256-GCM),
          server-side, per client. The post is a balanced journal entry: debit job wages and job
          fringe, credit wages payable and fringe payable, every line tagged to the project
          sub-customer and the Public Works class.
        </p>
        <table>
          <thead>
            <tr>
              <th>Client</th>
              <th>Status</th>
              <th>Realm</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => {
              const conn = byClient.get(c.id);
              return (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>
                    {conn ? <span className="chip ok">connected</span> : <span className="chip neutral">not connected</span>}
                  </td>
                  <td className="mono">{conn?.realm_id ?? ''}</td>
                  <td>
                    <a className="btn sm" href={`/api/qbo/connect?clientId=${c.id}`}>
                      {conn ? 'Reconnect' : 'Connect'}
                    </a>
                  </td>
                </tr>
              );
            })}
            {clients.length === 0 ? (
              <tr>
                <td colSpan={4} className="help">
                  No clients assigned to your account.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        <p className="help" style={{ marginTop: 12 }}>
          Connecting requires the Intuit environment variables (INTUIT_CLIENT_ID,
          INTUIT_CLIENT_SECRET, INTUIT_REDIRECT_URI) and ENCRYPTION_KEY to be set. The weekly posting
          runs from the Certified payroll screen once a payroll is certified.
        </p>
      </div>
    </>
  );
}
