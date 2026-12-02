// Server-side authorization guards for route handlers. Admin-ness and role are
// always read from the session (never the request body or a header). requireAdmin
// MUST gate any route that uses the service-role client, since the service role
// bypasses RLS and the route check is then the only gate.
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/database.types';
import { getSessionUser, type SessionUser, type UserRole } from '@/lib/db/queries';

type DbClient = SupabaseClient<Database>;

export type Gate = { ok: true; user: SessionUser } | { ok: false; response: NextResponse };

export async function requireUser(supabase: DbClient): Promise<Gate> {
  const user = await getSessionUser(supabase);
  if (!user) {
    return { ok: false, response: NextResponse.json({ error: 'not authenticated' }, { status: 401 }) };
  }
  return { ok: true, user };
}

export async function requireRole(supabase: DbClient, roles: UserRole[]): Promise<Gate> {
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate;
  if (!gate.user.role || !roles.includes(gate.user.role)) {
    return { ok: false, response: NextResponse.json({ error: 'forbidden' }, { status: 403 }) };
  }
  return gate;
}

export function requireAdmin(supabase: DbClient): Promise<Gate> {
  return requireRole(supabase, ['admin']);
}
