import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { listAuditRequests } from '@/lib/db/queries';

// Create (log) an incoming audit request. due_on = received_on + 10 calendar days
// is computed authoritatively inside create_audit_request(), which also writes the
// audit_log entry atomically.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;
  const body = (await req.json().catch(() => ({}))) as {
    firmClientId?: string;
    projectId?: string | null;
    fromParty?: string;
    requestText?: string;
    receivedOn?: string;
  };
  if (!body.firmClientId || !body.receivedOn) {
    return NextResponse.json({ error: 'firmClientId and receivedOn are required' }, { status: 400 });
  }
  const { data, error } = await supabase.rpc('create_audit_request', {
    p_firm_client_id: body.firmClientId,
    p_project_id: body.projectId ?? (null as unknown as string),
    p_from_party: body.fromParty ?? '',
    p_request_text: body.requestText ?? '',
    p_received_on: body.receivedOn,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 403 });
  return NextResponse.json({ auditRequest: data });
}

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;
  return NextResponse.json({ auditRequests: await listAuditRequests(supabase) });
}
