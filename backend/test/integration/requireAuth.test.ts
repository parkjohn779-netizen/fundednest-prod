import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Request, Response } from 'express';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { requireAuth } from '../../src/common/middleware/auth';
import { signAccessToken } from '../../src/modules/auth/jwt.util';

beforeAll(async () => {
  await startTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

afterEach(async () => {
  await clearTestDb();
});

function reqWithBearer(token: string): Request {
  return { headers: { authorization: `Bearer ${token}` } } as unknown as Request;
}

async function runRequireAuth(token: string): Promise<{ next: ReturnType<typeof vi.fn>; req: Request }> {
  const req = reqWithBearer(token);
  const next = vi.fn();
  await new Promise<void>((resolve) => {
    requireAuth(req, {} as Response, ((err?: unknown) => {
      next(err);
      resolve();
    }) as never);
  });
  return { next, req };
}

describe('requireAuth', () => {
  it('authenticates a token whose tokenVersion matches the current user record', async () => {
    const user = await User.create({ fullName: 'Trader', email: 'trader@example.com', passwordHash: 'x', role: 'trader', tokenVersion: 0 });
    const token = signAccessToken({ sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 });

    const { next, req } = await runRequireAuth(token);
    expect(next).toHaveBeenCalledWith(undefined);
    expect(req.auth?.sub).toBe(String(user._id));
  });

  it('rejects a token whose tokenVersion is stale (password changed / logged out everywhere since issuance)', async () => {
    const user = await User.create({ fullName: 'Trader', email: 'trader2@example.com', passwordHash: 'x', role: 'trader', tokenVersion: 0 });
    // Token issued while tokenVersion was 0, then the account's version was bumped (e.g. changePassword/logoutAllDevices).
    const token = signAccessToken({ sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 });
    await User.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } });

    const { next } = await runRequireAuth(token);
    expect(next).toHaveBeenCalled();
    expect(next.mock.calls[0][0]).toBeTruthy();
  });

  it('rejects a token for a user who has since been suspended, even with a matching tokenVersion', async () => {
    const user = await User.create({ fullName: 'Trader', email: 'trader3@example.com', passwordHash: 'x', role: 'trader', tokenVersion: 0, status: 'active' });
    const token = signAccessToken({ sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 });
    await User.updateOne({ _id: user._id }, { status: 'suspended' });

    const { next } = await runRequireAuth(token);
    expect(next).toHaveBeenCalled();
    expect(next.mock.calls[0][0]).toBeTruthy();
  });

  it('rejects a token for a user that no longer exists', async () => {
    const token = signAccessToken({ sub: '6a0000000000000000000000', role: 'trader', email: 'ghost@example.com', tokenVersion: 0 });
    const { next } = await runRequireAuth(token);
    expect(next).toHaveBeenCalled();
    expect(next.mock.calls[0][0]).toBeTruthy();
  });
});
