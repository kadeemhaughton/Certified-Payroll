import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, listAssignedClients } from '@/lib/db/queries';
import { AdminWorkspace } from './AdminWorkspace';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const supabase = await createSupabaseServerClient();
  const session = await getSessionUser(supabase);
  if (!session) redirect('/login');
  if (session.role !== 'admin') redirect('/');

  const clients = await listAssignedClients(supabase); // an admin sees every client
  return (
    <>
      <h1>Admin</h1>
      <p className="sub">Manage users, roles, and client assignments. A user sees only the clients assigned here.</p>
      <AdminWorkspace clients={clients.map((c) => ({ id: c.id, name: c.name }))} />
    </>
  );
}
