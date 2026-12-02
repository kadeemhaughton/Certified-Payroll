// ai_runs logging. Every AI run (deterministic or model-assisted) is recorded,
// RLS-scoped by firm_client_id, through the REQUEST-scoped server client (not the
// service role) so the row is attributable and visible only to assigned users. A
// run is written with accepted=null (pending); a human confirming the draft in
// the UI flips it via acceptAiRun. The model audit trail (raw text, validity) is
// folded into output_json, so no schema change is needed and the deterministic
// default writes no raw at all.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/database.types';
import type { AiProvider, FeatureName } from './types';
import { maskSsnDeep } from './pii';

type DbClient = SupabaseClient<Database>;
type AiRunInsert = Database['public']['Tables']['ai_runs']['Insert'];

export interface FeatureRunLog {
  feature: FeatureName;
  firmClientId: string;
  inputRef?: string | null;
  provider: AiProvider;
  model: string;
  usedModel: boolean;
  output: unknown;
  confidence?: number | null;
  raw?: string | null;
  valid?: boolean;
  validationError?: string | null;
}

// Insert a pending (accepted=null) ai_runs row and return its id, or null if the
// insert was refused (e.g. RLS). Logging is best-effort: a feature still returns
// its draft to the user even if the audit row could not be written.
export async function logFeatureRun(supabase: DbClient, log: FeatureRunLog): Promise<string | null> {
  // Deep-mask the WHOLE stored object: the feature result (which can carry raw
  // timesheet names or a model rationale) and the raw model text. This is the
  // single chokepoint that keeps a full SSN out of ai_runs no matter which
  // feature or path produced the output, deterministic paths included.
  const outputJson = maskSsnDeep({
    result: log.output,
    meta: {
      usedModel: log.usedModel,
      valid: log.valid ?? null,
      validationError: log.validationError ?? null,
      raw: log.raw ?? null,
    },
  });
  const row: AiRunInsert = {
    feature: log.feature,
    provider: log.provider,
    model: log.model,
    input_ref: log.inputRef ?? null,
    confidence: log.confidence ?? null,
    firm_client_id: log.firmClientId,
    accepted: null,
    reviewed_by: null,
    output_json: outputJson as unknown as AiRunInsert['output_json'],
  };
  const { data, error } = await supabase.from('ai_runs').insert(row).select('id').single();
  if (error) return null;
  return data?.id ?? null;
}

// Record a human's decision on a draft: accepted=true when they used it,
// accepted=false when they overrode or rejected it. reviewed_by is the acting
// user. Returns false if the update was refused.
export async function acceptAiRun(
  supabase: DbClient,
  id: string,
  reviewedBy: string,
  accepted: boolean,
): Promise<boolean> {
  const { error } = await supabase
    .from('ai_runs')
    .update({ accepted, reviewed_by: reviewedBy })
    .eq('id', id);
  return !error;
}
