import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, buildPayrollWorkspaceData } from '@/lib/db/queries';

// Everything the payroll workspace needs for one payroll: the editable line rows
// (with their ids), the header context, the signed-in user's role, and the
// available workflow actions. Used when the user switches payrolls in the client;
// the initial payroll is rendered from the server (see app/payroll/page.tsx), so
// the page shows data without a client fetch that could fail if the browser does
// not carry the session on XHR requests.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const session = await getSessionUser(supabase);
  if (!session) return NextResponse.json({ error: 'not authenticated' }, { status: 401 });

  const data = await buildPayrollWorkspaceData(supabase, id, session);
  if (!data) return NextResponse.json({ error: 'payroll not found or not accessible' }, { status: 404 });

  return NextResponse.json(data);
}
