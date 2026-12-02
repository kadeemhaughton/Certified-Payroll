// Defensive JSON parsing and a small JSON Schema validator. Model output is
// untrusted: it is parsed in a try/catch and validated against the feature's
// schema before the gateway will mark usedModel:true. On any failure the gateway
// falls back to the deterministic result, so an invalid or hallucinated value can
// never reach engine money math. No new dependency: hand-rolled to keep the
// offline / keyless promise and a small supply-chain surface.
import type { JSONSchema } from './types';

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: string };

export function safeParseJson(text: string): ParseResult {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'invalid JSON' };
  }
}

export type ValidateResult = { ok: true; value: unknown } | { ok: false; error: string };

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

function check(value: unknown, schema: JSONSchema, path: string): string | null {
  // Nullable: an explicit null passes when the schema allows it.
  if (value === null) {
    if (schema.nullable || schema.type === 'null') return null;
    return `${path || 'value'} is null`;
  }

  if (schema.enum) {
    if (!schema.enum.some((e) => e === value)) {
      return `${path || 'value'} is not one of the allowed values`;
    }
  }

  switch (schema.type) {
    case 'object': {
      if (typeOf(value) !== 'object') return `${path || 'value'} must be an object`;
      const obj = value as Record<string, unknown>;
      for (const req of schema.required ?? []) {
        if (!(req in obj)) return `${path ? path + '.' : ''}${req} is required`;
      }
      if (schema.properties) {
        for (const [k, sub] of Object.entries(schema.properties)) {
          if (k in obj) {
            const err = check(obj[k], sub, path ? `${path}.${k}` : k);
            if (err) return err;
          }
        }
      }
      return null;
    }
    case 'array': {
      if (!Array.isArray(value)) return `${path || 'value'} must be an array`;
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        return `${path || 'value'} must have at least ${schema.minItems} items`;
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        return `${path || 'value'} must have at most ${schema.maxItems} items`;
      }
      if (schema.items) {
        for (let i = 0; i < value.length; i++) {
          const err = check(value[i], schema.items, `${path || 'value'}[${i}]`);
          if (err) return err;
        }
      }
      return null;
    }
    case 'integer': {
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        return `${path || 'value'} must be an integer`;
      }
      return rangeError(value, schema, path);
    }
    case 'number': {
      if (typeof value !== 'number' || Number.isNaN(value)) {
        return `${path || 'value'} must be a number`;
      }
      return rangeError(value, schema, path);
    }
    case 'string':
      if (typeof value !== 'string') return `${path || 'value'} must be a string`;
      return null;
    case 'boolean':
      if (typeof value !== 'boolean') return `${path || 'value'} must be a boolean`;
      return null;
    case 'null':
      return value === null ? null : `${path || 'value'} must be null`;
    case undefined:
      // No declared type: accept any non-null value (null handled above).
      return null;
    default:
      return null;
  }
}

function rangeError(value: number, schema: JSONSchema, path: string): string | null {
  if (schema.minimum !== undefined && value < schema.minimum) {
    return `${path || 'value'} must be >= ${schema.minimum}`;
  }
  if (schema.maximum !== undefined && value > schema.maximum) {
    return `${path || 'value'} must be <= ${schema.maximum}`;
  }
  return null;
}

export function validateAgainstSchema(obj: unknown, schema: JSONSchema): ValidateResult {
  const err = check(obj, schema, '');
  return err ? { ok: false, error: err } : { ok: true, value: obj };
}
