import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { requireAdmin } from '@/lib/auth/guards';
import type { Database } from '@/lib/db/database.types';

export const runtime = 'nodejs';

type Role = Database['public']['Enums']['user_role'];
const ROLES: Role[] = ['offshore_preparer', 'onshore_approver', 'admin'];
const NULL_CLIENT = null as unknown as string;

// Set a user's role and/or replace their client assignments. Writes go through
// the cookie-bound client so the admin RLS policies are the true gate; the
// last-admin invariant is enforced by a database trigger. requireAdmin runs first
// so an RLS-violating write surfaces as a 403 rather than a silent 0-row no-op.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireAdmin(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as { role?: Role; clientIds?: string[] };
  if (body.role && !ROLES.includes(body.role)) {
    return NextResponse.json({ error: 'invalid role' }, { status: 400 });
  }

  if (body.role) {
    const { error } = await supabase.from('user_profiles').update({ role: body.role }).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await supabase.rpc('log_admin_event', {
      p_action: 'role_change',
      p_entity: 'user',
      p_entity_id: id,
      p_firm_client_id: NULL_CLIENT,
      p_after: { role: body.role },
    });
  }

  if (body.clientIds) {
    const { data: current } = await supabase
      .from('user_firm_clients')
      .select('firm_client_id')
      .eq('user_id', id);
    const have = new Set((current ?? []).map((r) => r.firm_client_id));
    const want = new Set(body.clientIds);
    const toAdd = [...want].filter((c) => !have.has(c));
    const toRemove = [...have].filter((c) => !want.has(c));

    if (toAdd.length) {
      const { error } = await supabase
        .from('user_firm_clients')
        .insert(toAdd.map((c) => ({ user_id: id, firm_client_id: c })));
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      await supabase.rpc('log_admin_event', {
        p_action: 'client_assign',
        p_entity: 'user',
        p_entity_id: id,
        p_firm_client_id: NULL_CLIENT,
        p_after: { added: toAdd },
      });
    }
    if (toRemove.length) {
      const { error } = await supabase
        .from('user_firm_clients')
        .delete()
        .eq('user_id', id)
        .in('firm_client_id', toRemove);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      await supabase.rpc('log_admin_event', {
        p_action: 'client_unassign',
        p_entity: 'user',
        p_entity_id: id,
        p_firm_client_id: NULL_CLIENT,
        p_after: { removed: toRemove },
      });
    }
  }

  return NextResponse.json({ ok: true });
}

// Disable (ban) a user rather than hard-deleting, to preserve the audit actor and
// the certified_by/submitted_by references. Cannot disable yourself or the last
// admin.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const gate = await requireAdmin(supabase);
  if (!gate.ok) return gate.response;
  if (id === gate.user.userId) {
    return NextResponse.json({ error: 'you cannot disable your own account' }, { status: 400 });
  }
  if (!hasServiceRole()) {
    return NextResponse.json({ error: 'service role not configured' }, { status: 503 });
  }

  const svc = createSupabaseServiceClient();
  const { data: target } = await svc.from('user_profiles').select('role').eq('id', id).maybeSingle();
  if (target?.role === 'admin') {
    // Disabling bans the user without changing their role, so counting admin rows
    // would include already-disabled admins. Require at least one OTHER admin who
    // can still sign in.
    const { data: admins } = await svc.from('user_profiles').select('id').eq('role', 'admin');
    const others = (admins ?? []).map((a) => a.id).filter((aid) => aid !== id);
    let hasActiveOther = false;
    for (const aid of others) {
      const { data: u } = await svc.auth.admin.getUserById(aid);
      const bannedUntil = (u?.user as { banned_until?: string | null } | null)?.banned_until;
      if (u?.user && !bannedUntil) {
        hasActiveOther = true;
        break;
      }
    }
    if (!hasActiveOther) {
      return NextResponse.json({ error: 'cannot disable the last active admin' }, { status: 400 });
    }
  }

  const { error } = await svc.auth.admin.updateUserById(id, { ban_duration: '876000h' });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await supabase.rpc('log_admin_event', {
    p_action: 'user_disable',
    p_entity: 'user',
    p_entity_id: id,
    p_firm_client_id: NULL_CLIENT,
    p_after: { disabled: true },
  });
  return NextResponse.json({ ok: true });
}
