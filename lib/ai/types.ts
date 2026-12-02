// Shared types for the provider-agnostic AI gateway (ENGINEERING_SPEC section 7).
//
// The whole point of this layer: a feature asks the gateway to do a task and gets
// back a DRAFT. The default provider is 'deterministic', which makes no network
// call and needs no key; the platform's built-in intelligence (the feature's own
// deterministic engine) is the whole answer. A self-hosted open model can be
// configured to help with the hard unstructured cases, and paid vendors sit
// behind the same interface but are never the default. No model value ever flows
// into money math, and nothing here certifies, files, or posts.

export type AiTask = 'vision_extract' | 'classify' | 'parse_determination' | 'explain' | 'draft';

export type AiProvider = 'deterministic' | 'selfhosted' | 'openai' | 'anthropic' | 'google';

// Matches the values written to ai_runs.feature.
export type FeatureName =
  | 'ingest_timesheet'
  | 'classify'
  | 'parse_determination'
  | 'explain_validation'
  | 'draft_audit_response';

// A small JSON Schema subset, enough to both constrain a self-hosted model's
// response_format and to validate any model output before it is trusted. It is
// also the contract-test fixture for each feature's output (spec section 11).
export interface JSONSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';
  properties?: Record<string, JSONSchema>;
  required?: string[];
  items?: JSONSchema;
  enum?: unknown[];
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  nullable?: boolean;
  additionalProperties?: boolean | JSONSchema;
}

export interface AiRequest {
  task: AiTask;
  input: unknown;
  schema?: JSONSchema;
  firmClientId?: string;
}

export interface AiResult {
  output: unknown;
  confidence?: number;
  provider: AiProvider;
  model: string;
  // false means either the deterministic no-op adapter ran, or a model call was
  // made but failed / returned invalid output. Either way the feature must use
  // its own built-in deterministic result, never the (absent or rejected) model
  // value.
  usedModel: boolean;
  // Raw model text and the parse/validate outcome, kept for audit traceability.
  // The deterministic path carries none of these.
  raw?: string | null;
  valid?: boolean;
  validationError?: string;
}

// What an adapter returns. The adapter only produces raw model text (or null to
// mean "no model answer"); the gateway owns parsing and schema validation so no
// adapter can smuggle an unvalidated object past the gate.
export interface RawCompletion {
  raw: string | null;
  confidence?: number;
}

export interface Adapter {
  name: AiProvider;
  complete(req: AiRequest): Promise<RawCompletion>;
}
