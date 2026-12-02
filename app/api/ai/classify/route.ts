import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { loadPayrollContext } from '@/lib/db/queries';
import {
  classifyText,
  resolveDetermination,
  isKnownClassification,
  LEXICON_VERSION,
  type ClassifyResult,
} from '@/lib/ai/features/classify';
import { runAi } from '@/lib/ai/gateway';
import { resolveProvider } from '@/lib/ai/config';
import { logFeatureRun } from '@/lib/ai/log';
import { classifySchema } from '@/lib/ai/schemas';
import type { AiProvider } from '@/lib/ai/types';
import type { InForceDetermination } from '@/lib/regwatch/types';
import type { Database } from '@/lib/db/database.types';

export const runtime = 'nodejs';

function toInForce(rows: Database['public']['Tables']['determinations']['Row'][]): InForceDetermination[] {
  return rows.map((d) => ({
    id: d.id,
    craft: d.craft,
    classification: d.classification,
    county: d.county,
    effectiveOn: d.effective_on,
    baseRateCents: d.base_rate_cents,
    fringeRateCents: d.fringe_rate_cents,
    expiresOn: d.expires_on,
  }));
}

// Feature 6.2: suggest a classification for a free-text work description. The
// deterministic keyword matcher is the default; a self-hosted model is consulted
// only when the matcher has no confident hit AND a provider is configured, and
// its answer is forced back through the deterministic determination resolution
// (rejected if it is not a real classification). The suggestion only pre-fills a
// field; the preparer confirms, and the engine computes money from the accepted
// determination, never from this.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as {
    text?: string;
    county?: string;
    payrollId?: string;
    firmClientId?: string;
    asOf?: string;
  };
  const text = (body.text ?? '').toString();
  if (!text.trim()) return NextResponse.json({ error: 'text is required' }, { status: 400 });

  let county = body.county ?? '';
  let onDate = body.asOf ?? new Date().toISOString().slice(0, 10);
  let firmClientId = body.firmClientId ?? null;

  if (body.payrollId) {
    const ctx = await loadPayrollContext(supabase, body.payrollId);
    if (!ctx) return NextResponse.json({ error: 'payroll not found or not accessible' }, { status: 404 });
    county = county || (ctx.project.county ?? '');
    onDate = ctx.payroll.week_ending ?? onDate;
    firmClientId = ctx.firmClientId;
  }
  if (!firmClientId) return NextResponse.json({ error: 'firmClientId or payrollId is required' }, { status: 400 });

  let dets: InForceDetermination[] = [];
  if (county) {
    const { data } = await supabase.from('determinations').select('*').eq('county', county);
    dets = toInForce(data ?? []);
  }

  // Deterministic classification first.
  let result: ClassifyResult = classifyText(text);
  let provider: AiProvider = 'deterministic';
  let model = `deterministic@classify-${LEXICON_VERSION}`;
  let usedModel = false;
  let raw: string | null = null;
  let valid: boolean | undefined;
  let validationError: string | null | undefined;

  // Optional model help only on a weak deterministic hit, and only if configured.
  if (result.confidence < 0.9 && resolveProvider('classify') !== 'deterministic') {
    const ai = await runAi({ task: 'classify', input: { text, county }, schema: classifySchema, firmClientId });
    raw = ai.raw ?? null;
    valid = ai.valid;
    validationError = ai.validationError ?? null;
    if (ai.usedModel && ai.output && typeof ai.output === 'object') {
      const m = ai.output as { classification?: string; confidence?: number; rationale?: string };
      // A model may only pick a real known classification; never invent one.
      if (m.classification && isKnownClassification(m.classification, dets)) {
        result = {
          craftKey: result.craftKey,
          classification: m.classification,
          confidence: typeof m.confidence === 'number' ? m.confidence : result.confidence,
          rationale: m.rationale ?? result.rationale,
        };
        provider = ai.provider;
        model = ai.model;
        usedModel = true;
      }
    }
  }

  const det = result.classification ? resolveDetermination(result, dets, county, onDate) : null;
  const output = {
    classification: result.classification,
    determination_id: det?.id ?? null,
    confidence: result.confidence,
    rationale: result.rationale,
  };

  const aiRunId = await logFeatureRun(supabase, {
    feature: 'classify',
    firmClientId,
    inputRef: body.payrollId ? `payroll:${body.payrollId}` : `county:${county}`,
    provider,
    model,
    usedModel,
    output,
    confidence: result.confidence,
    raw,
    valid,
    validationError,
  });

  return NextResponse.json({ ...output, aiRunId, provider, usedModel });
}
