import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';

export const runtime = 'nodejs';

// Create a project under an assigned client. RLS (projects_rw) is the true gate;
// the firm-client check returns a clean 403 for an unassigned client instead of a
// silent zero-row write.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as {
    firmClientId?: string;
    name?: string;
    awardingBody?: string;
    county?: string;
    bidAdvertisedOn?: string;
  };
  if (!body.firmClientId) return NextResponse.json({ error: 'firmClientId is required' }, { status: 400 });
  if (!body.name?.trim()) return NextResponse.json({ error: 'name is required' }, { status: 400 });

  const { data: fc } = await supabase.from('firm_clients').select('id').eq('id', body.firmClientId).maybeSingle();
  if (!fc) return NextResponse.json({ error: 'not assigned to this client' }, { status: 403 });

  const ins = await supabase
    .from('projects')
    .insert({
      firm_client_id: body.firmClientId,
      name: body.name.trim(),
      awarding_body: body.awardingBody?.trim() || null,
      county: body.county?.trim() || null,
      bid_advertised_on: body.bidAdvertisedOn || null,
      status: 'active',
    })
    .select('id, name')
    .single();
  if (ins.error || !ins.data) return NextResponse.json({ error: ins.error?.message ?? 'create failed' }, { status: 403 });

  return NextResponse.json({ ok: true, project: ins.data });
}
