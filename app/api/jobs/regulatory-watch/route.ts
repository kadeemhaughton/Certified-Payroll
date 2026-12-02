import { NextResponse } from 'next/server';
import { checkCronSecret } from '@/lib/api/cron-auth';
import { createSupabaseServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { runRegulatoryWatch } from '@/lib/regwatch/run';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Vercel Cron entry. Service-role, no user session, guarded by CRON_SECRET.
export async function GET(req: Request) {
  if (!checkCronSecret(req)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!hasServiceRole()) {
    return NextResponse.json({ error: 'service role not configured' }, { status: 503 });
  }
  try {
    const summary = await runRegulatoryWatch(createSupabaseServiceClient());
    return NextResponse.json({ ok: true, summary });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
