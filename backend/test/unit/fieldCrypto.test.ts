import { beforeEach, describe, expect, it } from 'vitest';
import crypto from 'crypto';
import { env } from '../../src/config/env';
import { encryptField, decryptField } from '../../src/common/utils/fieldCrypto';

describe('fieldCrypto', () => {
  beforeEach(() => {
    env.FIELD_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
  });

  it('round-trips without storing the value in the clear', () => {
    const stored = encryptField('JBSWY3DPEHPK3PXP');
    expect(stored).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptField(stored)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('still reads secrets stored before encryption was turned on', () => {
    expect(decryptField('JBSWY3DPEHPK3PXP')).toBe('JBSWY3DPEHPK3PXP');
  });

  it('refuses a tampered value', () => {
    const stored = encryptField('secret');
    const last = stored.slice(-2, -1) === 'A' ? 'B' : 'A';
    expect(() => decryptField(stored.slice(0, -2) + last + stored.slice(-1))).toThrow();
  });

  it('stores as-is with no key, and refuses to guess when one is missing', () => {
    const stored = encryptField('secret');
    env.FIELD_ENCRYPTION_KEY = '';
    expect(encryptField('secret')).toBe('secret');
    expect(() => decryptField(stored)).toThrow(/FIELD_ENCRYPTION_KEY/);
  });
});
