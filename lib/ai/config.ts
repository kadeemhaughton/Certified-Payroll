// Gateway configuration, read from the environment. The default, with NOTHING
// set, is the built-in deterministic path: provider 'deterministic', zero
// network, zero key. A self-hosted open model is enabled by setting AI_PROVIDER
// (or a per-task AI_PROVIDER_<TASK>) to 'selfhosted' plus AI_BASE_URL and
// AI_MODEL; it needs no paid key (Ollama / llama.cpp / vLLM run keyless locally,
// with an optional operator-chosen token the firm controls). Paid vendors are
// only ever selected when AI_PROVIDER explicitly names them AND their key is set.
import type { AiProvider, AiTask } from './types';

const PROVIDERS: readonly AiProvider[] = [
  'deterministic',
  'selfhosted',
  'openai',
  'anthropic',
  'google',
];

// Providers that require a paid vendor API key. 'deterministic' and 'selfhosted'
// are never on this list, so the default install and the self-hosted path never
// need a paid key.
const PAID_PROVIDERS: readonly AiProvider[] = ['openai', 'anthropic', 'google'];

function suffix(task: AiTask): string {
  return task.toUpperCase();
}

function readEnv(base: string, task: AiTask): string | undefined {
  // Per-task override wins over the global setting.
  return process.env[`${base}_${suffix(task)}`] ?? process.env[base];
}

export function isPaidProvider(provider: AiProvider): boolean {
  return PAID_PROVIDERS.includes(provider);
}

// The provider for a task: per-task override, then global AI_PROVIDER, then the
// deterministic default. An unrecognized value falls back to deterministic
// rather than erroring, so a typo can never accidentally select a paid vendor.
export function resolveProvider(task: AiTask): AiProvider {
  const raw = (readEnv('AI_PROVIDER', task) ?? '').trim().toLowerCase();
  return (PROVIDERS as readonly string[]).includes(raw) ? (raw as AiProvider) : 'deterministic';
}

export function resolveModel(task: AiTask): string {
  return (readEnv('AI_MODEL', task) ?? '').trim();
}

export function resolveBaseUrl(task: AiTask): string {
  // No baked-in default: a self-hosted endpoint's host and port must be explicit
  // (llama.cpp's default port in particular is ambiguous), or local calls would
  // silently hit the wrong place.
  return (readEnv('AI_BASE_URL', task) ?? '').trim().replace(/\/+$/, '');
}

// The operator-chosen token for a self-hosted endpoint, or the vendor key for a
// paid provider. Empty for a keyless local server, in which case no Authorization
// header is sent.
export function resolveToken(task: AiTask): string {
  return (readEnv('AI_API_KEY', task) ?? '').trim();
}

export interface ProviderConfig {
  provider: AiProvider;
  model: string;
  baseUrl: string;
  token: string;
}

// Resolve and validate a task's provider configuration. Throws only for a
// misconfigured non-default provider (a paid provider with no key, or selfhosted
// with no base URL); the deterministic default never throws.
export function resolveConfig(task: AiTask): ProviderConfig {
  const provider = resolveProvider(task);
  const cfg: ProviderConfig = {
    provider,
    model: resolveModel(task),
    baseUrl: resolveBaseUrl(task),
    token: resolveToken(task),
  };
  if (provider === 'selfhosted' && !cfg.baseUrl) {
    throw new Error(`AI_BASE_URL is required when AI_PROVIDER is 'selfhosted' (task ${task})`);
  }
  if (isPaidProvider(provider) && !cfg.token) {
    throw new Error(`AI_API_KEY is required when AI_PROVIDER is '${provider}' (task ${task})`);
  }
  return cfg;
}
