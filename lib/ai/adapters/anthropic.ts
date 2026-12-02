// Anthropic vendor adapter. Present for provider-agnosticism (spec section 7);
// never the default, never required. The factory throws without an explicit key.
// Uses the Messages API and asks for a single JSON object, which the gateway then
// parses and schema-validates like any other untrusted model output.
import type { Adapter, RawCompletion } from '../types';
import type { ProviderConfig } from '../config';
import { PROMPT_BY_TASK } from '../prompts';

const BASE_URL = 'https://api.anthropic.com';

export function makeAnthropicAdapter(cfg: ProviderConfig): Adapter {
  if (!cfg.token) throw new Error('Anthropic adapter requires AI_API_KEY');
  const model = cfg.model || 'claude-3-5-haiku-latest';
  return {
    name: 'anthropic',
    async complete(req): Promise<RawCompletion> {
      const res = await fetch(`${BASE_URL}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.token,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1024,
          temperature: 0,
          system: PROMPT_BY_TASK[req.task],
          messages: [{ role: 'user', content: JSON.stringify(req.input) }],
        }),
      });
      if (!res.ok) return { raw: null };
      const data = (await res.json()) as { content?: { text?: unknown }[] };
      const text = data?.content?.[0]?.text;
      return { raw: typeof text === 'string' ? text : null };
    },
  };
}
