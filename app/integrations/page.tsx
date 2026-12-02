import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, listAssignedClients, listAllProjects } from '@/lib/db/queries';
import { IntegrationsClient, type ConnectionInfo, type MappingInfo } from './IntegrationsClient';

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

  const [clients, projects] = await Promise.all([listAssignedClients(supabase), listAllProjects(supabase)]);
  const { data: conns } = await supabase
    .from('qbo_connections')
    .select('firm_client_id, realm_id, env, needs_reauth');
  const { data: maps } = await supabase.from('qbo_account_mappings').select('*');

  const connections: ConnectionInfo[] = (conns ?? []).map((c) => ({
    firmClientId: c.firm_client_id,
    realmId: c.realm_id,
    env: c.env,
    needsReauth: c.needs_reauth,
  }));
  const mappings: MappingInfo[] = (maps ?? []).map((m) => ({
    firmClientId: m.firm_client_id,
    projectId: m.project_id,
    jobWagesAccountRef: m.job_wages_account_ref,
    jobFringeAccountRef: m.job_fringe_account_ref,
    wagesPayableAccountRef: m.wages_payable_account_ref,
    fringePayableAccountRef: m.fringe_payable_account_ref,
    subCustomerRef: m.sub_customer_ref,
    classRef: m.class_ref,
  }));

  return (
    <>
      <h1>Integrations</h1>
      <p className="sub">QuickBooks Online job costing. The weekly journal entry derives from the certified payroll.</p>
      {connected ? <div className="banner ok">QuickBooks connection saved.</div> : null}
      <IntegrationsClient
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        projects={projects}
        connections={connections}
        mappings={mappings}
      />
    </>
  );
}
