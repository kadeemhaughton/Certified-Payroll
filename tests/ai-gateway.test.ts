import { describe, it, expect, vi, afterEach } from 'vitest';
import { runAi } from '@/lib/ai/gateway';
import { resolveProvider, resolveConfig } from '@/lib/ai/config';
import { classifySchema } from '@/lib/ai/schemas';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function stubFetch(content: string, ok = true) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 404,
    json: async () => ({ choices: [{ message: { content } }] }),
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const VALID_CLASSIFY = JSON.stringify({
  classification: 'Inside Wireman (Electrician)',
  determination_id: null,
  confidence: 0.9,
  rationale: 'matched wiring',
});

describe('provider selection', () => {
  it('defaults to deterministic with no env', () => {
    vi.stubEnv('AI_PROVIDER', '');
    expect(resolveProvider('classify')).toBe('deterministic');
    expect(resolveProvider('explain')).toBe('deterministic');
  });

  it('honors a per-task override above the global provider', () => {
    vi.stubEnv('AI_PROVIDER', 'selfhosted');
    vi.stubEnv('AI_PROVIDER_CLASSIFY', 'openai');
    expect(resolveProvider('classify')).toBe('openai');
    expect(resolveProvider('explain')).toBe('selfhosted');
  });

  it('falls back to deterministic for an unrecognized provider (never a paid typo)', () => {
    vi.stubEnv('AI_PROVIDER', 'opanai');
    expect(resolveProvider('classify')).toBe('deterministic');
  });

  it('throws for a misconfigured non-default provider', () => {
    vi.stubEnv('AI_PROVIDER', 'openai'); // no key
    expect(() => resolveConfig('classify')).toThrow();
    vi.stubEnv('AI_PROVIDER', 'selfhosted'); // no base url
    vi.stubEnv('AI_BASE_URL', '');
    expect(() => resolveConfig('classify')).toThrow();
  });
});

describe('runAi deterministic default', () => {
  it('makes ZERO network calls and returns usedModel:false', async () => {
    vi.stubEnv('AI_PROVIDER', '');
    const fetchMock = stubFetch('{}');
    const r = await runAi({ task: 'classify', input: { text: 'wiring', county: 'Alameda' }, schema: classifySchema });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.usedModel).toBe(false);
    expect(r.provider).toBe('deterministic');
    expect(r.model).toBe('none');
    expect(r.output).toBeNull();
  });
});

describe('runAi self-hosted path', () => {
  it('posts the OpenAI-compatible body and returns validated output', async () => {
    vi.stubEnv('AI_PROVIDER', 'selfhosted');
    vi.stubEnv('AI_BASE_URL', 'http://localhost:11434');
    vi.stubEnv('AI_MODEL', 'llama3.2');
    const fetchMock = stubFetch(VALID_CLASSIFY);
    const r = await runAi({ task: 'classify', input: { text: 'wiring a panel', county: 'Alameda' }, schema: classifySchema });

    expect(r.usedModel).toBe(true);
    expect(r.provider).toBe('selfhosted');
    expect((r.output as { classification: string }).classification).toBe('Inside Wireman (Electrician)');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:11434/v1/chat/completions');
    const body = JSON.parse(init.body as string);
    expect(body.stream).toBe(false);
    expect(body.temperature).toBe(0);
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema.strict).toBe(false);
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('sends Authorization only when a token is set', async () => {
    vi.stubEnv('AI_PROVIDER', 'selfhosted');
    vi.stubEnv('AI_BASE_URL', 'http://localhost:11434');
    vi.stubEnv('AI_MODEL', 'llama3.2');
    vi.stubEnv('AI_API_KEY', 'operator-token');
    const fetchMock = stubFetch(VALID_CLASSIFY);
    await runAi({ task: 'classify', input: { text: 'x', county: 'Y' }, schema: classifySchema });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer operator-token');
  });

  it('masks PII out of the outgoing request body', async () => {
    vi.stubEnv('AI_PROVIDER', 'selfhosted');
    vi.stubEnv('AI_BASE_URL', 'http://localhost:11434');
    vi.stubEnv('AI_MODEL', 'llama3.2');
    const fetchMock = stubFetch(VALID_CLASSIFY);
    await runAi({
      task: 'classify',
      input: { text: 'worker 123-45-6789 wiring', county: 'Alameda', firmClientId: 'secret-uuid' },
      schema: classifySchema,
    });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const sent = init.body as string;
    expect(sent).not.toContain('123-45-6789');
    expect(sent).toContain('XXX-XX-6789');
    expect(sent).not.toContain('secret-uuid');
  });

  it('falls back (usedModel:false) on invalid JSON', async () => {
    vi.stubEnv('AI_PROVIDER', 'selfhosted');
    vi.stubEnv('AI_BASE_URL', 'http://localhost:11434');
    vi.stubEnv('AI_MODEL', 'llama3.2');
    stubFetch('this is not json');
    const r = await runAi({ task: 'classify', input: { text: 'x', county: 'Y' }, schema: classifySchema });
    expect(r.usedModel).toBe(false);
    expect(r.output).toBeNull();
    expect(r.valid).toBe(false);
  });

  it('falls back (usedModel:false) on schema mismatch and never surfaces the bad value', async () => {
    vi.stubEnv('AI_PROVIDER', 'selfhosted');
    vi.stubEnv('AI_BASE_URL', 'http://localhost:11434');
    vi.stubEnv('AI_MODEL', 'llama3.2');
    stubFetch(JSON.stringify({ classification: 'X', confidence: 5 })); // out of range, missing fields
    const r = await runAi({ task: 'classify', input: { text: 'x', county: 'Y' }, schema: classifySchema });
    expect(r.usedModel).toBe(false);
    expect(r.output).toBeNull();
  });

  it('falls back (usedModel:false) on a model-not-loaded 404', async () => {
    vi.stubEnv('AI_PROVIDER', 'selfhosted');
    vi.stubEnv('AI_BASE_URL', 'http://localhost:11434');
    vi.stubEnv('AI_MODEL', 'missing');
    stubFetch('', false);
    const r = await runAi({ task: 'classify', input: { text: 'x', county: 'Y' }, schema: classifySchema });
    expect(r.usedModel).toBe(false);
  });
});

describe('runAi paid provider without a key', () => {
  it('degrades to deterministic instead of throwing, and makes no call', async () => {
    vi.stubEnv('AI_PROVIDER', 'openai');
    const fetchMock = stubFetch(VALID_CLASSIFY);
    const r = await runAi({ task: 'classify', input: { text: 'x', county: 'Y' }, schema: classifySchema });
    expect(r.usedModel).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.validationError).toBeTruthy();
  });
});
