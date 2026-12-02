// Shared OpenAI-compatible chat-completions client. One implementation serves a
// self-hosted open model (Ollama / llama.cpp / vLLM all expose
// POST {base}/v1/chat/completions) and the OpenAI vendor. It asks for
// schema-constrained JSON, sends Authorization only when a token is set (local
// servers run keyless), forces stream:false to get a single object, and NEVER
// throws on a model-level failure: a non-2xx (e.g. model-not-loaded 404) returns
// { raw: null } so the gateway falls back to the deterministic path. Only a
// genuine network error propagates, which the gateway also catches.
import type { AiRequest, RawCompletion } from '../types';
import { PROMPT_BY_TASK } from '../prompts';

export async function openAiCompatibleComplete(opts: {
  baseUrl: string;
  model: string;
  token: string;
  req: AiRequest;
}): Promise<RawCompletion> {
  const { baseUrl, model, token, req } = opts;
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: PROMPT_BY_TASK[req.task] },
      { role: 'user', content: JSON.stringify(req.input) },
    ],
    stream: false,
    temperature: 0,
  };
  if (req.schema) {
    // strict:false on purpose. OpenAI's strict json_schema subset forbids what
    // these schemas use (nullable, objects without additionalProperties:false),
    // so strict:true makes the OpenAI vendor path reject every request. Local
    // servers (Ollama/llama.cpp/vLLM) grammar-constrain from the schema itself
    // regardless of this flag, and the gateway re-parses and re-validates every
    // response and falls back deterministically, so correctness never relies on
    // the provider enforcing the shape.
    body.response_format = {
      type: 'json_schema',
      json_schema: { name: req.task, strict: false, schema: req.schema },
    };
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) return { raw: null };
  const data = (await res.json()) as {
    choices?: { message?: { content?: unknown } }[];
  };
  const content = data?.choices?.[0]?.message?.content;
  return { raw: typeof content === 'string' ? content : null };
}
