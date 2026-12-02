import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { requireAdmin } from '@/lib/auth/guards';
import type { Database } from '@/lib/db/database.types';

export const runtime = 'nodejs';

type Role = Database['public']['Enums']['user_role'];
const ROLES: Role[] = ['offshore_preparer', 'onshore_approver', 'admin'];

function generatePassword(): string {
  return `${randomBytes(18).toString('base64url')}A9!`;
}

// List every user for the admin console. Emails live in auth.users, so this uses
// the service-role client; requireAdmin is therefore the only gate.
export async function GET() {
  const supabase = await createSupabaseServerClient();
  const gate = await requireAdmin(supabase);
  if (!gate.ok) return gate.response;
  if (!hasServiceRole()) {
    return NextResponse.json({ error: 'service role not configured' }, { status: 503 });
  }
  const svc = createSupabaseServiceClient();
  const { data: list, error } = await svc.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (error) return NextResponse.json({ error: error.message }, { status: 502 });

  const { data: profiles } = await svc.from('user_profiles').select('id, role, full_name');
  const { data: assignments } = await svc.from('user_firm_clients').select('user_id, firm_client_id');
  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));
  const clientsByUser = new Map<string, string[]>();
  for (const a of assignments ?? []) {
    const arr = clientsByUser.get(a.user_id) ?? [];
    arr.push(a.firm_client_id);
    clientsByUser.set(a.user_id, arr);
  }

  const users = list.users.map((u) => ({
    id: u.id,
    email: u.email ?? null,
    fullName:
      profileById.get(u.id)?.full_name ??
      ((u.user_metadata as { full_name?: string } | null)?.full_name ?? null),
    role: profileById.get(u.id)?.role ?? null,
    clientIds: clientsByUser.get(u.id) ?? [],
    disabled: Boolean((u as { banned_until?: string | null }).banned_until),
  }));

  return NextResponse.json({ users }, { headers: { 'Cache-Control': 'no-store' } });
}

// Create a user via the Auth admin API, then their profile and assignments.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireAdmin(supabase);
  if (!gate.ok) return gate.response;
  if (!hasServiceRole()) {
    return NextResponse.json({ error: 'service role not configured' }, { status: 503 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    email?: string;
    fullName?: string;
    role?: Role;
    clientIds?: string[];
    password?: string;
  };
  if (!body.email || !body.role || !ROLES.includes(body.role)) {
    return NextResponse.json({ error: 'email and a valid role are required' }, { status: 400 });
  }

  const svc = createSupabaseServiceClient();
  const password = body.password || generatePassword();
  const { data: created, error } = await svc.auth.admin.createUser({
    email: body.email,
    password,
    email_confirm: true,
    user_metadata: { full_name: body.fullName ?? null },
  });
  if (error || !created?.user) {
    return NextResponse.json({ error: error?.message ?? 'user creation failed' }, { status: 400 });
  }
  const userId = created.user.id;

  const { error: profileError } = await svc
    .from('user_profiles')
    .upsert({ id: userId, role: body.role, full_name: body.fullName ?? null });
  if (profileError) {
    // Compensate: do not leave an auth user with no profile.
    await svc.auth.admin.deleteUser(userId);
    return NextResponse.json({ error: `profile creation failed: ${profileError.message}` }, { status: 400 });
  }

  if (body.clientIds?.length) {
    const { error: assignError } = await svc
      .from('user_firm_clients')
      .insert(body.clientIds.map((c) => ({ user_id: userId, firm_client_id: c })));
    if (assignError) {
      return NextResponse.json({ error: `assignment failed: ${assignError.message}`, userId }, { status: 400 });
    }
  }

  await supabase.rpc('log_admin_event', {
    p_action: 'user_create',
    p_entity: 'user',
    p_entity_id: userId,
    p_firm_client_id: null as unknown as string,
    p_after: { email: body.email, role: body.role },
  });

  // Return the generated password only when the admin did not supply one, so it
  // can be handed off securely. It is never logged.
  return NextResponse.json({ userId, tempPassword: body.password ? undefined : password });
}
