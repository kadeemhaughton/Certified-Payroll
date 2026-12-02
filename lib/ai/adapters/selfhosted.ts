// Self-hosted open-model adapter. Speaks the OpenAI-compatible API that Ollama,
// llama.cpp and vLLM all expose, against an operator-provided AI_BASE_URL and
// AI_MODEL. Keyless by default; sends an Authorization header only when the
// operator set AI_API_KEY (a token they chose for their own server, not a paid
// vendor key). This is the recommended way to add real model help while keeping
// the no-paid-key constraint intact.
import type { Adapter } from '../types';
import type { ProviderConfig } from '../config';
import { openAiCompatibleComplete } from './openai-compatible';

export function makeSelfhostedAdapter(cfg: ProviderConfig): Adapter {
  return {
    name: 'selfhosted',
    complete: (req) =>
      openAiCompatibleComplete({ baseUrl: cfg.baseUrl, model: cfg.model, token: cfg.token, req }),
  };
}
