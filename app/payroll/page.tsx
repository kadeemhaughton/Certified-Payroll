import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, listAssignedClients, listProjects, listPayrolls } from '@/lib/db/queries';
import { PayrollWorkspace, type ClientNode } from './PayrollWorkspace';

export const dynamic = 'force-dynamic';

export default async function PayrollPage() {
  const supabase = await createSupabaseServerClient();
  const session = await getSessionUser(supabase);
  if (!session) redirect('/login');

  const clients = await listAssignedClients(supabase);
  const clientNodes: ClientNode[] = [];
  for (const c of clients) {
    const projects = await listProjects(supabase, c.id);
    const projectNodes = [];
    for (const p of projects) {
      const payrolls = await listPayrolls(supabase, p.id);
      projectNodes.push({
        id: p.id,
        name: p.name,
        payrolls: payrolls.map((pr) => ({
          id: pr.id,
          number: pr.payroll_number,
          weekEnding: pr.week_ending,
          status: pr.status,
        })),
      });
    }
    clientNodes.push({ id: c.id, name: c.name, pwcr: c.pwcr_number, projects: projectNodes });
  }

  return (
    <>
      <h1>Certified payroll</h1>
      <p className="sub">
        Enter hours, validate against the California daily overtime and fringe rules, certify, and
        file. The engine is the single source of truth; every export derives from it.
      </p>
      <PayrollWorkspace clients={clientNodes} role={session.role} />
    </>
  );
}
