import { describe, it, expect, beforeAll } from 'vitest';
import { encryptSecret, decryptSecret } from '@/lib/crypto';

describe('token encryption (AES-256-GCM)', () => {
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
  });

  it('round-trips a QBO refresh token', () => {
    const secret = 'AB11730000000abcDEF.refresh.token.value';
    const enc = encryptSecret(secret);
    expect(enc).not.toContain(secret);
    expect(decryptSecret(enc)).toBe(secret);
  });

  it('produces a different ciphertext each time (random IV)', () => {
    const a = encryptSecret('same');
    const b = encryptSecret('same');
    expect(a).not.toBe(b);
    expect(decryptSecret(a)).toBe('same');
    expect(decryptSecret(b)).toBe('same');
  });
});
