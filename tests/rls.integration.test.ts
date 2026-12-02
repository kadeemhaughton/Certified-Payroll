// Integration test against the live Construction project. Proves RLS isolation,
// the onshore_approver certification gate, certified-payroll immutability, and the
// audit entry, all exercised through PostgREST as the signed-in user. Requires
// NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY; skipped otherwise, so
// CI without secrets stays green.
import { describe, it, expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { computePayroll } from '@/lib/engine';

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const RUN = Boolean(URL && ANON);

const HARLAND = '11111111-1111-1111-1111-111111111101';
const SOLEADO = '11111111-1111-1111-1111-111111111102';
const PROJECT = '22222222-2222-2222-2222-222222222201';
const DET_CARP = '33333333-3333-3333-3333-333333333301';
const WORKER = '44444444-4444-4444-4444-444444444401';
const SEEDED_DRAFT = '55555555-5555-5555-5555-555555555501';
const PASSWORD = 'Passw0rd!demo';

async function signIn(email: string) {
  const client = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`sign-in failed for ${email}: ${error.message}`);
  return client;
}

describe.skipIf(!RUN)('RLS and certification (integration)', () => {
  it('a preparer sees only the client they are assigned to', async () => {
    const c = await signIn('preparer@plumbline.test');
    const { data } = await c.from('firm_clients').select('id');
    const ids = (data ?? []).map((r) => r.id);
    expect(ids).toContain(HARLAND);
    expect(ids).not.toContain(SOLEADO);
    expect(ids.length).toBe(1);
  });

  it('an admin sees every client', async () => {
    const c = await signIn('admin@plumbline.test');
    const { data } = await c.from('firm_clients').select('id');
    expect((data ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('an unauthenticated client sees no clients', async () => {
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const { data } = await anon.from('firm_clients').select('id');
    expect((data ?? []).length).toBe(0);
  });

  it('a preparer cannot certify a payroll', async () => {
    const c = await signIn('preparer@plumbline.test');
    const computed = computePayroll([
      { workerName: 'M. Delgado', classification: 'Carpenter (Journeyman)', base: 45, fringe: 30, days: [8, 8, 10, 8, 8, 0, 0] },
    ]);
    const { error } = await c.rpc('certify_payroll', {
      p_payroll_id: SEEDED_DRAFT,
      p_computed: computed as unknown as never,
    });
    expect(error).toBeTruthy();
    expect(error?.message ?? '').toMatch(/onshore_approver/i);
  });

  const CARPENTER_WEEK = [8, 8, 10, 8, 8, 0, 0];
  const CARPENTER_COMPUTED = () =>
    computePayroll([
      { workerName: 'M. Delgado', classification: 'Carpenter (Journeyman)', base: 45, fringe: 30, days: CARPENTER_WEEK },
    ]);

  async function createDraft(preparer: Awaited<ReturnType<typeof signIn>>, num: number): Promise<string> {
    const { data: created, error } = await preparer
      .from('payrolls')
      .insert({ project_id: PROJECT, week_ending: '2026-11-29', payroll_number: num, status: 'draft' })
      .select('id')
      .single();
    expect(error).toBeFalsy();
    const payrollId = created!.id;
    await preparer.from('payroll_lines').insert({
      payroll_id: payrollId,
      worker_id: WORKER,
      classification: 'Carpenter (Journeyman)',
      determination_id: DET_CARP,
      hours_by_day_json: CARPENTER_WEEK,
    });
    return payrollId;
  }

  it('an approver cannot certify a draft that was never submitted for review', async () => {
    const preparer = await signIn('preparer@plumbline.test');
    const payrollId = await createDraft(preparer, 91000 + Math.floor(Math.random() * 8000));
    const approver = await signIn('approver@plumbline.test');
    const { error } = await approver.rpc('certify_payroll', {
      p_payroll_id: payrollId,
      p_computed: CARPENTER_COMPUTED() as unknown as never,
    });
    expect(error).toBeTruthy();
    expect(error?.message ?? '').toMatch(/submitted for review/i);
  });

  it('submit then certify: the handoff holds, the snapshot is frozen and audited', async () => {
    const preparer = await signIn('preparer@plumbline.test');
    const payrollId = await createDraft(preparer, 92000 + Math.floor(Math.random() * 7000));
    const { error: eSubmit } = await preparer.rpc('submit_for_review', { p_payroll_id: payrollId });
    expect(eSubmit).toBeFalsy();

    const approver = await signIn('approver@plumbline.test');
    const { data: certified, error: eCertify } = await approver.rpc('certify_payroll', {
      p_payroll_id: payrollId,
      p_computed: CARPENTER_COMPUTED() as unknown as never,
    });
    expect(eCertify).toBeFalsy();
    expect((certified as { status: string }).status).toBe('certified');

    const { error: eTamper } = await approver
      .from('payrolls')
      .update({ computed_json: { tampered: true } as unknown as never })
      .eq('id', payrollId);
    expect(eTamper).toBeTruthy();

    const { error: eAgain } = await approver.rpc('certify_payroll', {
      p_payroll_id: payrollId,
      p_computed: CARPENTER_COMPUTED() as unknown as never,
    });
    expect(eAgain).toBeTruthy();

    const { data: logs } = await approver
      .from('audit_log')
      .select('action, entity_id')
      .eq('entity_id', payrollId)
      .eq('action', 'certify');
    expect((logs ?? []).length).toBeGreaterThanOrEqual(1);
  });

  it('a preparer cannot approve a determination change or close an audit request', async () => {
    const preparer = await signIn('preparer@plumbline.test');
    const zero = '00000000-0000-0000-0000-000000000000';
    const approve = await preparer.rpc('approve_regulatory_flag', { p_flag_id: zero });
    expect(approve.error?.message ?? '').toMatch(/onshore_approver/i);
    const close = await preparer.rpc('close_audit_request', { p_id: zero });
    expect(close.error?.message ?? '').toMatch(/onshore_approver/i);
  });
});
