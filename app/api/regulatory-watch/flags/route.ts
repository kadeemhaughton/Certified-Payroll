import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { listWatchFlags } from '@/lib/db/queries';

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;
  return NextResponse.json({ flags: await listWatchFlags(supabase) });
}
