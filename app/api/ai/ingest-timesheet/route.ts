import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/guards';
import { ingestTimesheet, INGEST_VERSION, type TimesheetTemplate } from '@/lib/ai/features/ingest-timesheet';
import { logFeatureRun } from '@/lib/ai/log';

export const runtime = 'nodejs';

// Feature 6.1: extract timesheet rows as a DRAFT for the preview grid. Structured
// files (CSV/TSV) are parsed deterministically with no network and no key. A
// PDF/image is pixels a CSV parser cannot read: Phase 3 ships the built-in
// structured path and routes PDF/image to manual entry (or a self-hosted vision
// model once the operator wires one), never a paid call and never fabricated
// hours. Nothing is written to payroll_lines here; money is computed by the
// engine only after the preparer imports confirmed rows.
export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const gate = await requireUser(supabase);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => ({}))) as {
    firmClientId?: string;
    text?: string;
    delimiter?: string;
    template?: TimesheetTemplate;
    source?: { kind?: string; storagePath?: string };
  };
  if (!body.firmClientId) return NextResponse.json({ error: 'firmClientId is required' }, { status: 400 });

  // Confirm the caller is assigned to this client (RLS returns the row only then).
  const { data: fc } = await supabase.from('firm_clients').select('id').eq('id', body.firmClientId).maybeSingle();
  if (!fc) return NextResponse.json({ error: 'not assigned to this client' }, { status: 403 });

  const kind = body.source?.kind;
  const isUnstructured = kind === 'pdf' || kind === 'image';

  let result: ReturnType<typeof ingestTimesheet>;
  let note: string | undefined;

  if (typeof body.text === 'string' && body.text.length > 0) {
    result = ingestTimesheet({ text: body.text, delimiter: body.delimiter, template: body.template });
  } else if (isUnstructured) {
    // No deterministic extractor for pixels; do not call any network or guess.
    result = { rows: [], meta: { parsedBy: 'autodetect', needsReview: true, lowConfidenceCount: 0 } };
    note =
      'PDF and image timesheets require a configured self-hosted vision model. Upload a CSV or TSV, or enter the hours manually.';
  } else {
    return NextResponse.json({ error: 'provide CSV/TSV text, or a pdf/image source' }, { status: 400 });
  }

  const aiRunId = await logFeatureRun(supabase, {
    feature: 'ingest_timesheet',
    firmClientId: body.firmClientId,
    inputRef: `ingest:${kind ?? 'csv'}:${INGEST_VERSION}`,
    provider: 'deterministic',
    model: `deterministic@ingest-${INGEST_VERSION}`,
    usedModel: false,
    output: { rows: result.rows, meta: result.meta },
  });

  return NextResponse.json({ ...result, note, aiRunId, provider: 'deterministic', usedModel: false });
}
