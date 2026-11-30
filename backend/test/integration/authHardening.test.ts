import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { TOTP, NobleCryptoPlugin, ScureBase32Plugin } from 'otplib';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { ApiKey } from '../../src/models/ApiKey';
import { AuditLog } from '../../src/models/AuditLog';
import { DeviceSession } from '../../src/models/DeviceSession';
import { env } from '../../src/config/env';
import { AuthService } from '../../src/modules/auth/auth.service';
import { TwoFactorService } from '../../src/modules/auth/twoFactor.service';
import { ApiKeyService } from '../../src/modules/api-keys/apiKey.service';
import { requireAuth, requireAuthDuringPasswordReset, requireStaffTwoFactor } from '../../src/common/middleware/auth';
import { signAccessToken } from '../../src/modules/auth/jwt.util';
import { assertSafeWebhookUrl } from '../../src/common/utils/webhookUrl.util';
import { escapeRegex } from '../../src/common/utils/format';
import { AppError } from '../../src/common/errors/AppError';
import type { Request, Response } from 'express';

let seq = 0;
const device = { ip: '1.1.1.1', deviceFingerprint: 'fp' } as never;
const totp = new TOTP({ crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });

async function seedUser(overrides: Record<string, unknown> = {}) {
  seq += 1;
  return User.create({ fullName: 'Auth Test', email: `auth${seq}@example.com`, passwordHash: 'x', role: 'trader', ...overrides });
}

function run(middleware: typeof requireAuth, req: Partial<Request>): Promise<unknown> {
  return new Promise((resolve) => middleware(req as Request, {} as Response, resolve));
}

function bearer(user: { _id: unknown; role: string; email: string; tokenVersion: number }) {
  const token = signAccessToken({ sub: String(user._id), role: user.role as never, email: user.email, tokenVersion: user.tokenVersion });
  return { headers: { authorization: `Bearer ${token}` } };
}

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

describe('API keys', () => {
  async function liveKeys(userId: unknown) {
    return ApiKey.countDocuments({ userId, revokedAt: { $exists: false } });
  }

  it('end when the password is reset, so a thief loses access', async () => {
    const user = await seedUser();
    await ApiKeyService.create(String(user._id), 'bot');
    const rawToken = 'a'.repeat(64);
    await User.updateOne({ _id: user._id }, {
      passwordResetTokenHash: crypto.createHash('sha256').update(rawToken).digest('hex'),
      passwordResetTokenExpiresAt: new Date(Date.now() + 60_000),
    });

    await AuthService.resetPassword(rawToken, 'NewPassword123!');

    expect(await liveKeys(user._id)).toBe(0);
  });

  it('end on logout from all devices', async () => {
    const user = await seedUser();
    await ApiKeyService.create(String(user._id), 'bot');
    await AuthService.logoutAllDevices(String(user._id));
    expect(await liveKeys(user._id)).toBe(0);
  });
});

describe('refresh token replay', () => {
  async function replayedSession(ageMs: number) {
    const user = await seedUser();
    const refreshToken = jwt.sign({ sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 }, env.JWT_REFRESH_SECRET);
    await DeviceSession.create({
      userId: user._id,
      refreshTokenHash: crypto.createHash('sha256').update(refreshToken).digest('hex'),
      isRevoked: true,
      ip: '1.1.1.1',
      deviceFingerprint: 'fp',
      lastUsedAt: new Date(Date.now() - ageMs),
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const live = await DeviceSession.create({ userId: user._id, refreshTokenHash: 'other', isRevoked: false, ip: '1.1.1.1', deviceFingerprint: 'fp', expiresAt: new Date(Date.now() + 86_400_000) });
    return { refreshToken, live };
  }

  it('ends every session when a long-used token reappears', async () => {
    const { refreshToken, live } = await replayedSession(10 * 60 * 1000);
    await expect(AuthService.refresh(refreshToken, device)).rejects.toThrow(/revoked/);
    expect((await DeviceSession.findById(live._id))?.isRevoked).toBe(true);
  });

  it('forgives two tabs racing the same refresh', async () => {
    const { refreshToken, live } = await replayedSession(1000);
    await expect(AuthService.refresh(refreshToken, device)).rejects.toThrow(/revoked/);
    expect((await DeviceSession.findById(live._id))?.isRevoked).toBe(false);
  });
});

describe('two-factor codes', () => {
  it('work once only', async () => {
    const secret = totp.generateSecret();
    const user = await seedUser({ twoFactorEnabled: true, twoFactorSecret: secret });
    const code = await totp.generate({ secret });
    const subject = { _id: user._id, twoFactorSecret: secret, twoFactorBackupCodes: [], save: vi.fn() };

    expect(await TwoFactorService.verifyCodeOrBackup(subject, code)).toBe(true);
    expect(await TwoFactorService.verifyCodeOrBackup(subject, code)).toBe(false);
  });
});

describe('access gates', () => {
  it('blocks a forced-reset user everywhere except the reset path', async () => {
    const user = await seedUser({ mustResetPassword: true });
    const blocked = await run(requireAuth, bearer(user));
    expect((blocked as AppError).code).toBe('PASSWORD_RESET_REQUIRED');
    expect(await run(requireAuthDuringPasswordReset, bearer(user))).toBeUndefined();
  });

  it('blocks money actions for staff without 2FA, but not for those with it', async () => {
    const without = await seedUser({ role: 'admin' });
    const withIt = await seedUser({ role: 'admin', twoFactorEnabled: true });
    const auth = (u: { _id: unknown }) => ({ auth: { sub: String(u._id) } }) as unknown as Partial<Request>;

    expect(((await run(requireStaffTwoFactor, auth(without))) as AppError).code).toBe('STAFF_2FA_REQUIRED');
    expect(await run(requireStaffTwoFactor, auth(withIt))).toBeUndefined();
  });

  it('rejects a token signed with an unexpected algorithm', async () => {
    const user = await seedUser();
    const token = jwt.sign({ sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 }, env.JWT_ACCESS_SECRET, { algorithm: 'HS512' });
    const result = await run(requireAuth, { headers: { authorization: `Bearer ${token}` } });
    expect((result as AppError).statusCode).toBe(401);
  });
});

describe('audit log', () => {
  it('cannot be changed or removed through the model', async () => {
    const entry = await AuditLog.create({ action: 'x', targetType: 'y' });
    await expect(AuditLog.updateOne({ _id: entry._id }, { action: 'z' })).rejects.toThrow(/immutable/);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/immutable/);
    entry.action = 'z';
    await expect(entry.save()).rejects.toThrow(/immutable/);
  });
});

describe('input handling', () => {
  it('refuses a webhook aimed at IPv4 written as IPv6', async () => {
    await expect(assertSafeWebhookUrl('http://[::ffff:10.0.0.1]/hook')).rejects.toThrow(/private|reserved/);
  });

  it('escapes regex syntax in searches', () => {
    expect(new RegExp(escapeRegex('(a+)+$')).test('(a+)+$')).toBe(true);
  });
});
