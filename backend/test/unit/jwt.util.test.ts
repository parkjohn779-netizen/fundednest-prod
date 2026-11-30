import { describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { env } from '../../src/config/env';
import { signAccessToken, verifyAccessToken } from '../../src/modules/auth/jwt.util';

describe('verifyAccessToken', () => {
  it('accepts a real access token', () => {
    const token = signAccessToken({ sub: 'user1', role: 'trader', email: 'trader@example.com', tokenVersion: 0 });
    const payload = verifyAccessToken(token);
    expect(payload.sub).toBe('user1');
    expect(payload.role).toBe('trader');
  });

  it('rejects a 2FA challenge token even though it is signed with the same secret', () => {
    // Mirrors twoFactor.service.ts's issueChallengeToken exactly - a
    // signature-valid token for a completely different purpose that must
    // never be usable as a full access token. This is the regression test
    // for a bug where login()'s pre-2FA challenge token authenticated as a
    // real, fully-privileged session on any route that didn't also check role.
    const challengeToken = jwt.sign({ sub: 'user1', purpose: 'two_factor_challenge' }, env.JWT_ACCESS_SECRET, { expiresIn: '5m' });
    expect(() => verifyAccessToken(challengeToken)).toThrow();
  });

  it('rejects a token missing any required access-token field', () => {
    const missingRole = jwt.sign({ sub: 'user1', email: 'trader@example.com', tokenVersion: 0 }, env.JWT_ACCESS_SECRET);
    expect(() => verifyAccessToken(missingRole)).toThrow();

    const missingTokenVersion = jwt.sign({ sub: 'user1', role: 'trader', email: 'trader@example.com' }, env.JWT_ACCESS_SECRET);
    expect(() => verifyAccessToken(missingTokenVersion)).toThrow();
  });

  it('rejects a token signed with the wrong secret', () => {
    const forged = jwt.sign({ sub: 'user1', role: 'trader', email: 'trader@example.com', tokenVersion: 0 }, 'wrong-secret');
    expect(() => verifyAccessToken(forged)).toThrow();
  });
});
