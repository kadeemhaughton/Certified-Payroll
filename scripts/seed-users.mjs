#!/usr/bin/env node
// Create the demo users via the Supabase Auth admin API, then their profiles and
// client assignments. Requires NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and
// SUPABASE_SERVICE_ROLE_KEY. Run after supabase/seed.sql has created the clients.
//
//   SUPABASE_SERVICE_ROLE_KEY=... npm run seed:users
//
// Password defaults to Passw0rd!demo; override with SEED_PASSWORD.
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.');
  process.exit(1);
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const PASSWORD = process.env.SEED_PASSWORD || 'Passw0rd!demo';
const HARLAND = '11111111-1111-1111-1111-111111111101';

const users = [
  { email: 'preparer@plumbline.test', role: 'offshore_preparer', fullName: 'Priya Nair', clients: [HARLAND] },
  { email: 'approver@plumbline.test', role: 'onshore_approver', fullName: 'Dana Ruiz', clients: [HARLAND] },
  { email: 'admin@plumbline.test', role: 'admin', fullName: 'Admin', clients: [] },
];

async function findUserId(email) {
  // Paginate listUsers to find an existing account.
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email === email);
    if (hit) return hit.id;
    if (data.users.length < 200) break;
  }
  return null;
}

for (const u of users) {
  let userId = null;
  const { data, error } = await admin.auth.admin.createUser({
    email: u.email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: u.fullName },
  });
  if (error) {
    if (/already|exist|registered/i.test(error.message)) {
      userId = await findUserId(u.email);
    } else {
      console.error(`createUser failed for ${u.email}: ${error.message}`);
      continue;
    }
  } else {
    userId = data.user.id;
  }
  if (!userId) {
    console.error(`could not resolve a user id for ${u.email}`);
    continue;
  }

  const { error: pErr } = await admin.from('user_profiles').upsert({ id: userId, role: u.role, full_name: u.fullName });
  if (pErr) console.error(`profile upsert failed for ${u.email}: ${pErr.message}`);

  for (const clientId of u.clients) {
    const { error: aErr } = await admin.from('user_firm_clients').upsert({ user_id: userId, firm_client_id: clientId });
    if (aErr) console.error(`assignment failed for ${u.email}: ${aErr.message}`);
  }

  console.log(`seeded ${u.email} (${u.role})`);
}

console.log('Done. Password:', PASSWORD);
