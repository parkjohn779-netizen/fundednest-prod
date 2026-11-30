import { describe, expect, it } from 'vitest';
import { TOTP, NobleCryptoPlugin, ScureBase32Plugin } from 'otplib';

// Exercises the exact TOTP construction used in twoFactor.service.ts against
// a real generate -> verify round trip, since this is security-critical and
// the otplib v13 plugin API is easy to misconfigure silently.
const totp = new TOTP({
  issuer: 'FundedNest',
  crypto: new NobleCryptoPlugin(),
  base32: new ScureBase32Plugin(),
});

describe('TOTP round trip (mirrors twoFactor.service.ts configuration)', () => {
  it('accepts a code generated from the same secret', async () => {
    const secret = totp.generateSecret();
    const code = await totp.generate({ secret });

    const result = await totp.verify(code, { secret, epochTolerance: 30 });
    expect(result.valid).toBe(true);
  });

  it('rejects a code generated from a different secret', async () => {
    const secretA = totp.generateSecret();
    const secretB = totp.generateSecret();
    const codeFromA = await totp.generate({ secret: secretA });

    const result = await totp.verify(codeFromA, { secret: secretB, epochTolerance: 30 });
    expect(result.valid).toBe(false);
  });

  it('rejects a garbage code', async () => {
    const secret = totp.generateSecret();
    const result = await totp.verify('000000', { secret, epochTolerance: 30 });
    expect(result.valid).toBe(false);
  });

  it('produces a valid otpauth:// URI for QR enrollment', () => {
    const secret = totp.generateSecret();
    const uri = totp.toURI({ label: 'trader@example.com', issuer: 'FundedNest', secret });
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(uri).toContain('FundedNest');
  });
});
