import { describe, it, expect } from 'vitest';
import { safeParseJson, validateAgainstSchema } from '@/lib/ai/validate';
import { classifySchema, visionExtractSchema, explainSchema } from '@/lib/ai/schemas';

describe('safeParseJson', () => {
  it('parses valid JSON', () => {
    expect(safeParseJson('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });
  it('rejects non-JSON without throwing', () => {
    const r = safeParseJson('not json {');
    expect(r.ok).toBe(false);
  });
});

describe('validateAgainstSchema', () => {
  it('accepts a well-formed classify object', () => {
    const r = validateAgainstSchema(
      { classification: 'Electrician', determination_id: null, confidence: 0.9, rationale: 'matched' },
      classifySchema,
    );
    expect(r.ok).toBe(true);
  });

  it('rejects a confidence out of range', () => {
    const r = validateAgainstSchema(
      { classification: 'Electrician', determination_id: null, confidence: 1.4, rationale: 'x' },
      classifySchema,
    );
    expect(r.ok).toBe(false);
  });

  it('rejects a missing required field', () => {
    const r = validateAgainstSchema({ confidence: 0.5, rationale: 'x' }, classifySchema);
    expect(r.ok).toBe(false);
  });

  it('enforces the 7-length hours array for vision_extract', () => {
    const bad = { rows: [{ name: 'A', classification: 'Laborer', hours_by_day: [8, 8, 8], confidence: 1 }] };
    expect(validateAgainstSchema(bad, visionExtractSchema).ok).toBe(false);
    const good = {
      rows: [{ name: 'A', classification: 'Laborer', hours_by_day: [8, 8, 8, 8, 8, 0, 0], confidence: 1 }],
    };
    expect(validateAgainstSchema(good, visionExtractSchema).ok).toBe(true);
  });

  it('rejects an out-of-range day value', () => {
    const bad = {
      rows: [{ name: 'A', classification: 'Laborer', hours_by_day: [8, 8, 8, 8, 8, 0, 99], confidence: 1 }],
    };
    expect(validateAgainstSchema(bad, visionExtractSchema).ok).toBe(false);
  });

  it('validates the explain array shape', () => {
    const ok = validateAgainstSchema(
      [{ flag: 'daily_overtime', explanation: 'x', suggested_fix: 'y' }],
      explainSchema,
    );
    expect(ok.ok).toBe(true);
    const notArray = validateAgainstSchema({ flag: 'x' }, explainSchema);
    expect(notArray.ok).toBe(false);
  });
});
