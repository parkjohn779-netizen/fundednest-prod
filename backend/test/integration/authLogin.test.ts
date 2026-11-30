import { describe, expect, it, beforeAll, afterAll, beforeEach, vi, afterEach } from 'vitest';
import bcrypt from 'bcryptjs';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { FraudEngineService } from '../../src/modules/fraud-engine/fraudEngine.service';
import { AuthService } from '../../src/modules/auth/auth.service';

describe('AuthService.login', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    // login() fires FraudEngineService.evaluateUser() in the background
    // (`void`, by design) - left real, it can still be mid-query when this
    // describe block's afterAll closes the test DB connection, throwing an
    // unrelated unhandled MongoClientClosedError that fails the whole
    // `npm test` run despite every actual assertion passing.
    vi.spyOn(FraudEngineService, 'evaluateUser').mockResolvedValue({ score: 0, level: 'low' });
    vi.spyOn(FraudEngineService, 'recordIpLogin').mockResolvedValue({} as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const PASSWORD = 'CorrectHorse123!';
  const DEVICE = { ip: '5.5.5.5', deviceFingerprint: 'fp', userAgent: 'Mozilla/5.0' };

  async function seedTrader(overrides: Record<string, unknown> = {}) {
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    return User.create({
      fullName: 'Test Trader',
      email: `trader-${Date.now()}-${Math.random()}@example.com`,
      passwordHash,
      role: 'trader',
      isEmailVerified: true,
      ...overrides,
    });
  }

  it('logs in with the correct password and records lastLoginAt/lastLoginIp', async () => {
    const user = await seedTrader();

    const result = await AuthService.login(user.email, PASSWORD, DEVICE);
    expect(result).toMatchObject({ requiresTwoFactor: false });

    const updated = await User.findById(user._id);
    expect(updated!.lastLoginIp).toBe(DEVICE.ip);
    expect(updated!.lastLoginAt).toBeInstanceOf(Date);
  });

  it('rejects an incorrect password', async () => {
    const user = await seedTrader();

    await expect(AuthService.login(user.email, 'wrong-password', DEVICE)).rejects.toThrow();
  });

  it('rejects a suspended account even with the correct password', async () => {
    const user = await seedTrader({ status: 'suspended' });

    await expect(AuthService.login(user.email, PASSWORD, DEVICE)).rejects.toThrow();
  });
});
