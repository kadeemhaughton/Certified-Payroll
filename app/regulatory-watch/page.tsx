import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, listWatchFlags } from '@/lib/db/queries';
import { RegulatoryWatchWorkspace } from './RegulatoryWatchWorkspace';

export const dynamic = 'force-dynamic';

export default async function RegulatoryWatchPage() {
  const supabase = await createSupabaseServerClient();
  const session = await getSessionUser(supabase);
  if (!session) redirect('/login');
  const flags = await listWatchFlags(supabase);
  return (
    <>
      <h1>Wage rates and regulatory watch</h1>
      <p className="sub">
        Fetched determination changes await human approval. No rate goes into force until an approver
        accepts it here; approval re-validates the open draft payrolls that use it.
      </p>
      <RegulatoryWatchWorkspace role={session.role} initialFlags={flags} />
    </>
  );
}
