import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, listAssignedClients, listAllProjects, listAuditRequests } from '@/lib/db/queries';
import { ComplianceWorkspace } from './ComplianceWorkspace';

export const dynamic = 'force-dynamic';

export default async function CompliancePage() {
  const supabase = await createSupabaseServerClient();
  const session = await getSessionUser(supabase);
  if (!session) redirect('/login');

  const [clients, projects, requests] = await Promise.all([
    listAssignedClients(supabase),
    listAllProjects(supabase),
    listAuditRequests(supabase),
  ]);

  // "Today" for the countdown is the firm's jurisdiction (California).
  const asOf = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

  return (
    <>
      <h1>Compliance</h1>
      <p className="sub">
        Audit requests and the Labor Code 1776 ten-day response clock. The clock uses calendar days
        (pending counsel confirmation of calendar vs business days).
      </p>
      <ComplianceWorkspace
        asOf={asOf}
        role={session.role}
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        projects={projects}
        initialRequests={requests}
      />
    </>
  );
}
