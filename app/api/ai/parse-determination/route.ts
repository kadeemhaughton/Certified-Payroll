import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { parseDeterminationFeature, PARSE_DET_VERSION } from '@/lib/ai/features/parse-determination';
import type { DirParseContext } from '@/lib/regwatch/parse-dir';
import type { SamParseContext } from '@/lib/regwatch/parse-sam';
import type { InForceDetermination } from '@/lib/regwatch/types';
import { logFeatureRun } from '@/lib/ai/log';

export const runtime = 'nodejs';

// Feature 6.3: parse a wage determination and diff it against the in-force row,
// as a DRAFT for a reviewer. Reuses the Phase 2 deterministic parsers; on layout
// drift it reports parseShapeOk:false with no rate rather than guessing. This
// route NEVER writes a determinations row and never raises a flag from
// user-supplied text: the sanctioned path for a rate to enter the engine remains
// the regulatory-watch review queue (approve_regulatory_flag), which is fed by
// the scheduled fetch, not by pasted input. The result is a parsing aid only.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as {
    provider?: 'dir' | 'sam';
    text?: string;
    ctx?: DirParseContext | SamParseContext;
    classification?: string;
    firmClientId?: string;
    inForceId?: string;
  };
  if (body.provider !== 'dir' && body.provider !== 'sam') {
    return NextResponse.json({ error: "provider must be 'dir' or 'sam'" }, { status: 400 });
  }
  if (typeof body.text !== 'string' || !body.ctx) {
    return NextResponse.json({ error: 'text and ctx are required' }, { status: 400 });
  }
  if (!body.firmClientId) return NextResponse.json({ error: 'firmClientId is required' }, { status: 400 });
  const { data: fc } = await supabase.from('firm_clients').select('id').eq('id', body.firmClientId).maybeSingle();
  if (!fc) return NextResponse.json({ error: 'not assigned to this client' }, { status: 403 });

  let inForce: InForceDetermination | null = null;
  if (body.inForceId) {
    const { data: d } = await supabase.from('determinations').select('*').eq('id', body.inForceId).maybeSingle();
    if (d) {
      inForce = {
        id: d.id,
        craft: d.craft,
        classification: d.classification,
        county: d.county,
        effectiveOn: d.effective_on,
        baseRateCents: d.base_rate_cents,
        fringeRateCents: d.fringe_rate_cents,
        expiresOn: d.expires_on,
      };
    }
  }

  const result = parseDeterminationFeature({
    provider: body.provider,
    text: body.text,
    ctx: body.ctx,
    classification: body.classification,
    inForce,
  });

  const aiRunId = await logFeatureRun(supabase, {
    feature: 'parse_determination',
    firmClientId: body.firmClientId,
    inputRef: `parse:${body.provider}:${PARSE_DET_VERSION}`,
    provider: 'deterministic',
    model: `deterministic@parse-${PARSE_DET_VERSION}`,
    usedModel: false,
    output: { ...result, rows: undefined },
    confidence: result.confidence,
  });

  return NextResponse.json({ result, aiRunId, provider: 'deterministic', usedModel: false });
}
