import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { fringeCredit } from '@/lib/engine';

export const runtime = 'nodejs';

// Annualized fringe credit calculator (Labor Code 1773.1, as amended by AB 889,
// Ch. 626, Stats. 2025). A what-if tool; it computes through the same engine
// function the money layer uses, so the figure is consistent with how fringe is
// credited everywhere else. annualHours is TOTAL hours on public and private work
// for the worker. Inputs are dollars; outputs are cents.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as {
    annualCost?: number;
    annualHours?: number;
    required?: number;
  };
  const annualCost = Math.max(0, Number(body.annualCost) || 0);
  const annualHours = Math.max(0, Number(body.annualHours) || 0);
  const required = Math.max(0, Number(body.required) || 0);

  const { creditCents, shortfallCents } = fringeCredit(annualCost, annualHours, required);
  return NextResponse.json({ creditCents, shortfallCents });
}
