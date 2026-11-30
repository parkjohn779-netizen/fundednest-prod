import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { TradingAccount } from '../../src/models/TradingAccount';
import { AccountsService } from '../../src/modules/accounts/accounts.service';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';

beforeAll(async () => {
  await startTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

afterEach(async () => {
  await clearTestDb();
});

async function seedAccount(overrides: Record<string, unknown> = {}) {
  const owner = await User.create({ fullName: 'Trader', email: `trader-${Date.now()}-${Math.random()}@example.com`, passwordHash: 'x', role: 'trader' });

  const account = await TradingAccount.create({
    userId: owner._id,
    accountNumber: `FN-LIFECYCLE-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `TRD${Math.floor(Math.random() * 1e8)}`,
    tradingPasswordHash: 'x',
    accountKind: 'live',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: buildRuleSet('standard', 'two_step'),
    accountSize: 10000,
    initialBalance: 10000,
    balance: 10000,
    equity: 10000,
    highestEquity: 10000,
    dayStartEquity: 10000,
    dayStartDate: '2026-01-01',
    phaseStartBalance: 10000,
    phase: 'phase_1',
    status: 'active',
    ...overrides,
  });

  return { owner, account };
}

describe('AccountsService.setAccountLifecycleStatus', () => {
  it('suspends an account and records the reason', async () => {
    const { account } = await seedAccount();

    const updated = await AccountsService.setAccountLifecycleStatus(String(account._id), 'suspended', undefined, 'manual review');

    expect(updated.status).toBe('suspended');
    expect(updated.adminNotes).toBe('manual review');
  });

  it('reactivating clears breachedAt/breachReason', async () => {
    const { account } = await seedAccount({ status: 'breached', breachedAt: new Date(), breachReason: 'daily loss limit' });

    const updated = await AccountsService.setAccountLifecycleStatus(String(account._id), 'active');

    expect(updated.status).toBe('active');
    expect(updated.breachedAt).toBeUndefined();
    expect(updated.breachReason).toBeUndefined();
  });

  // Regression: setAccountLifecycleStatus previously loaded the document and
  // called .save(), which re-validates the ENTIRE document against its
  // schema - so a pre-existing, unrelated data issue on an old/legacy
  // account (nothing to do with the status change itself) would surface as
  // a 422 on suspend. It's now an atomic $set/$unset that only validates the
  // fields actually being written.
  it('suspends an account even when it has an unrelated legacy data issue', async () => {
    const { account } = await seedAccount();

    // Simulate a legacy document with an invalid value on a field the
    // suspend flow never touches, bypassing Mongoose's own validation via a
    // raw collection write (Model methods would reject this outright).
    await TradingAccount.collection.updateOne({ _id: account._id }, { $set: { challengeType: 'not-a-real-challenge-type' } });

    const updated = await AccountsService.setAccountLifecycleStatus(String(account._id), 'suspended', undefined, 'fraud review');

    expect(updated.status).toBe('suspended');
    expect(updated.adminNotes).toBe('fraud review');
  });

  it('throws not-found for a missing account', async () => {
    await expect(
      AccountsService.setAccountLifecycleStatus('507f1f77bcf86cd799439011', 'suspended'),
    ).rejects.toThrow('Account not found');
  });
});
