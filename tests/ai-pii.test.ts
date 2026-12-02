import { describe, it, expect } from 'vitest';
import { maskSsn, maskPii, maskSsnDeep, containsFullSsn } from '@/lib/ai/pii';

describe('maskSsn', () => {
  it('reduces a full SSN to the last four, with or without separators', () => {
    expect(maskSsn('SSN 123-45-6789 on file')).toBe('SSN XXX-XX-6789 on file');
    expect(maskSsn('123456789')).toBe('XXX-XX-6789');
    expect(maskSsn('123 45 6789')).toBe('XXX-XX-6789');
  });
  it('leaves non-SSN numbers alone', () => {
    expect(maskSsn('rate 52.00, phone 5551234')).toBe('rate 52.00, phone 5551234');
  });

  it('masks dot- and mixed-separated SSNs', () => {
    expect(maskSsn('ssn 123.45.6789 on file')).toBe('ssn XXX-XX-6789 on file');
    expect(maskSsn('123.45-6789')).toBe('XXX-XX-6789');
    expect(containsFullSsn('123.45.6789')).toBe(true);
  });
});

describe('maskSsnDeep', () => {
  it('masks SSNs at any depth and leaves structure and non-strings intact', () => {
    const out = maskSsnDeep({ a: 'x 123-45-6789', b: ['987.65.4321'], c: 5, d: { e: '111 22 3333' } }) as {
      a: string;
      b: string[];
      c: number;
      d: { e: string };
    };
    expect(containsFullSsn(out)).toBe(false);
    expect(out.c).toBe(5);
    expect(out.a).toContain('XXX-XX-6789');
  });
});

describe('maskPii default-deny allowlist', () => {
  it('drops off-allowlist top-level fields for classify', () => {
    const masked = maskPii(
      { text: 'wiring a panel', county: 'Alameda', firmClientId: 'secret-uuid', ssn: '123-45-6789' },
      'classify',
    ) as Record<string, unknown>;
    expect(masked.text).toBe('wiring a panel');
    expect(masked.county).toBe('Alameda');
    expect('firmClientId' in masked).toBe(false);
    expect('ssn' in masked).toBe(false);
  });

  it('keeps the timesheet source but masks any SSN inside it, and drops extras', () => {
    const masked = maskPii(
      {
        source: { kind: 'csv', text: 'Name,SSN,Mon\nJ. Okafor,123-45-6789,8' },
        contractorId: 'c1',
        firmClientId: 'drop-me',
        apiKey: 'drop-me-too',
      },
      'vision_extract',
    ) as Record<string, unknown>;
    expect('firmClientId' in masked).toBe(false);
    expect('apiKey' in masked).toBe(false);
    expect(containsFullSsn(masked)).toBe(false);
    const src = masked.source as { text: string };
    expect(src.text).toContain('XXX-XX-6789');
    expect(src.text).not.toContain('123-45-6789');
  });

  it('masks SSNs nested in arrays and objects', () => {
    const masked = maskPii(
      { flags: [{ code: 'x', level: 'warn', message: 'worker 987-65-4321 flagged' }] },
      'explain',
    );
    expect(containsFullSsn(masked)).toBe(false);
  });

  it('is idempotent', () => {
    const once = maskPii({ text: 'has 123-45-6789', county: 'X' }, 'classify');
    const twice = maskPii(once, 'classify');
    expect(twice).toEqual(once);
    expect(containsFullSsn(twice)).toBe(false);
  });

  it('never lets a full SSN reach the masked payload for any task', () => {
    const tasks = ['vision_extract', 'classify', 'parse_determination', 'explain', 'draft'] as const;
    for (const task of tasks) {
      const masked = maskPii(
        { text: '111-22-3333', source: { text: '111-22-3333' }, flags: ['111-22-3333'], note: '111-22-3333' },
        task,
      );
      expect(containsFullSsn(masked)).toBe(false);
    }
  });
});
