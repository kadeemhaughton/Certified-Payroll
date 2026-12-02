// Adapter factory. Builds ONLY the adapter the resolved config selected, so a
// missing paid-vendor key can never fail a deterministic or self-hosted run. The
// deterministic adapter is a shared singleton (it holds no config and makes no
// call).
import type { Adapter } from '../types';
import type { ProviderConfig } from '../config';
import { deterministicAdapter } from './deterministic';
import { makeSelfhostedAdapter } from './selfhosted';
import { makeOpenAiAdapter } from './openai';
import { makeAnthropicAdapter } from './anthropic';
import { makeGoogleAdapter } from './google';

export function buildAdapter(cfg: ProviderConfig): Adapter {
  switch (cfg.provider) {
    case 'deterministic':
      return deterministicAdapter;
    case 'selfhosted':
      return makeSelfhostedAdapter(cfg);
    case 'openai':
      return makeOpenAiAdapter(cfg);
    case 'anthropic':
      return makeAnthropicAdapter(cfg);
    case 'google':
      return makeGoogleAdapter(cfg);
    default:
      return deterministicAdapter;
  }
}

export { deterministicAdapter };
