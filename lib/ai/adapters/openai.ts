// OpenAI vendor adapter. Present so the gateway is genuinely provider-agnostic
// (spec section 7), but NEVER the default and NEVER required: the factory throws
// without an explicit key, and the gateway only builds it when AI_PROVIDER names
// 'openai'. A default or self-hosted install never constructs it.
import type { Adapter } from '../types';
import type { ProviderConfig } from '../config';
import { openAiCompatibleComplete } from './openai-compatible';

const DEFAULT_BASE_URL = 'https://api.openai.com';

export function makeOpenAiAdapter(cfg: ProviderConfig): Adapter {
  if (!cfg.token) throw new Error('OpenAI adapter requires AI_API_KEY');
  const baseUrl = cfg.baseUrl || DEFAULT_BASE_URL;
  const model = cfg.model || 'gpt-4o-mini';
  return {
    name: 'openai',
    complete: (req) => openAiCompatibleComplete({ baseUrl, model, token: cfg.token, req }),
  };
}
