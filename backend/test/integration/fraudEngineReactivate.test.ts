import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { FraudEngineService } from '../../src/modules/fraud-engine/fraudEngine.service';

async function seedUser(overrides: Record<string, unknown> = {}) {
  return User.create({
    fullName: 'Test Trader',
    email: `trader-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
    isEmailVerified: true,
    ...overrides,
  });
}

describe('FraudEngineService.reactivateUser', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('reactivates a suspended user', async () => {
    const admin = await seedUser({ role: 'admin' });
    const user = await seedUser({ status: 'suspended' });

    const reactivated = await FraudEngineService.reactivateUser(String(user._id), String(admin._id), 'reviewed');
    expect(reactivated.status).toBe('active');
  });

  it('refuses to reactivate a user who is not currently suspended (e.g. banned)', async () => {
    const admin = await seedUser({ role: 'admin' });
    const bannedUser = await seedUser({ status: 'banned' });

    await expect(FraudEngineService.reactivateUser(String(bannedUser._id), String(admin._id))).rejects.toThrow();
  });
});
