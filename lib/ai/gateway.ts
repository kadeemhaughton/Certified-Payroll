// The provider-agnostic gateway (ENGINEERING_SPEC section 7). runAi is the only
// way a feature reaches a model; it owns the three cross-cutting duties the model
// is never trusted with:
//   1. Provider selection, defaulting to 'deterministic' (a true no-op: zero
//      network, zero key). A feature treats usedModel:false as "use my own
//      built-in engine".
//   2. PII minimization: maskPii runs on the input BEFORE any adapter is called.
//   3. Defensive validation: model output is JSON-parsed and schema-checked; on
//      ANY failure (bad config, network error, non-JSON, schema mismatch) runAi
//      returns usedModel:false so the feature falls back deterministically. A
//      model value never reaches engine money math.
// Nothing here certifies, files, or posts: runAi only produces a draft.
import type { AiRequest, AiResult } from './types';
import { resolveProvider, resolveModel, resolveConfig } from './config';
import { buildAdapter } from './adapters';
import { maskPii } from './pii';
import { safeParseJson, validateAgainstSchema } from './validate';

export async function runAi(req: AiRequest): Promise<AiResult> {
  const provider = resolveProvider(req.task);

  // Default path: deterministic no-op. No config read, no masking, no network.
  if (provider === 'deterministic') {
    return { output: null, provider: 'deterministic', model: 'none', usedModel: false };
  }

  try {
    const cfg = resolveConfig(req.task); // throws if a non-default provider is misconfigured
    const adapter = buildAdapter(cfg); // throws for a paid provider with no key
    const masked = maskPii(req.input, req.task);
    const completion = await adapter.complete({ ...req, input: masked });

    if (completion.raw == null) {
      // Model declined / unavailable (e.g. model-not-loaded): fall back.
      return { output: null, provider, model: cfg.model || 'none', usedModel: false, raw: null };
    }

    const parsed = safeParseJson(completion.raw);
    if (!parsed.ok) {
      return {
        output: null,
        provider,
        model: cfg.model || 'none',
        usedModel: false,
        raw: completion.raw,
        valid: false,
        validationError: parsed.error,
      };
    }

    if (req.schema) {
      const v = validateAgainstSchema(parsed.value, req.schema);
      if (!v.ok) {
        return {
          output: null,
          provider,
          model: cfg.model || 'none',
          usedModel: false,
          raw: completion.raw,
          valid: false,
          validationError: v.error,
        };
      }
    }

    return {
      output: parsed.value,
      provider,
      model: cfg.model || 'none',
      confidence: completion.confidence,
      usedModel: true,
      raw: completion.raw,
      valid: true,
    };
  } catch (e) {
    // Misconfiguration or network error: never throw to the feature; degrade to
    // the deterministic path and record why.
    return {
      output: null,
      provider,
      model: resolveModel(req.task) || 'none',
      usedModel: false,
      validationError: e instanceof Error ? e.message : 'model call failed',
    };
  }
}
