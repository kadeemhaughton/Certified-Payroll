// Google (Gemini) vendor adapter. Present for provider-agnosticism (spec section
// 7); never the default, never required. The factory throws without an explicit
// key. Asks for application/json and returns the raw text for the gateway to
// parse and schema-validate.
import type { Adapter, RawCompletion } from '../types';
import type { ProviderConfig } from '../config';
import { PROMPT_BY_TASK } from '../prompts';

const BASE_URL = 'https://generativelanguage.googleapis.com';

export function makeGoogleAdapter(cfg: ProviderConfig): Adapter {
  if (!cfg.token) throw new Error('Google adapter requires AI_API_KEY');
  const model = cfg.model || 'gemini-1.5-flash';
  return {
    name: 'google',
    async complete(req): Promise<RawCompletion> {
      const url = `${BASE_URL}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.token)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: PROMPT_BY_TASK[req.task] }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify(req.input) }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      });
      if (!res.ok) return { raw: null };
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: unknown }[] } }[];
      };
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return { raw: typeof text === 'string' ? text : null };
    },
  };
}
