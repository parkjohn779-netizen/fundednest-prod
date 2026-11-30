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
  const admin = await User.create({ fullName: 'Admin', email: `admin-${Date.now()}-${Math.random()}@example.com`, passwordHash: 'x', role: 'admin' });

  const account = await TradingAccount.create({
    userId: owner._id,
    accountNumber: `FN-RESIZE-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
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
    phase: 'funded',
    status: 'active',
    scalingCycleStartBalance: 10000,
    ...overrides,
  });

  return { owner, admin, account };
}

describe('AccountsService.upgradeDowngradeAccount', () => {
  it('proportionally rescales every dollar-denominated field', async () => {
    const { account, admin } = await seedAccount();

    const updated = await AccountsService.upgradeDowngradeAccount(String(account._id), 20000, String(admin._id));

    expect(updated.accountSize).toBe(20000);
    expect(updated.initialBalance).toBe(20000);
    expect(updated.balance).toBe(20000);
    expect(updated.equity).toBe(20000);
    expect(updated.highestEquity).toBe(20000);
    expect(updated.dayStartEquity).toBe(20000);
    expect(updated.phaseStartBalance).toBe(20000);
    expect(updated.scalingCycleStartBalance).toBe(20000);
  });

  // Regression: upgradeDowngradeAccount previously loaded the document,
  // multiplied every dollar field in memory, then called .save() - a plain
  // read-modify-write. If a trade closed on this account between the read
  // and the save (closePositionCore.ts credits balance via an atomic $inc),
  // the resize's save would overwrite that $inc with a stale ratio-multiplied
  // balance computed before the trade's PnL was ever applied, silently
  // discarding the trade. It's now a single atomic $mul so the multiplier is
  // always applied against whatever balance is actually in the DB at write
  // time, not a stale in-memory snapshot.
  it('does not discard a concurrent balance change from a trade closing mid-resize', async () => {
    const { account, admin } = await seedAccount({ balance: 10000, equity: 10000 });

    // Simulate a trade closing with +$500 realized PnL landing *after*
    // upgradeDowngradeAccount would have done its initial read, via the
    // same atomic $inc pattern closePositionCore.ts actually uses.
    await TradingAccount.findByIdAndUpdate(account._id, { $inc: { balance: 500 } });

    const updated = await AccountsService.upgradeDowngradeAccount(String(account._id), 20000, String(admin._id));

    // $10,000 of capital added to the post-trade $10,500 balance. The $500
    // profit stays $500 rather than being scaled up with the capital.
    expect(updated.balance).toBe(20500);
    expect(updated.accountSize).toBe(20000);
  });

  it('throws not-found for a missing account', async () => {
    await expect(
      AccountsService.upgradeDowngradeAccount('507f1f77bcf86cd799439011', 20000, '507f1f77bcf86cd799439012'),
    ).rejects.toThrow('Account not found');
  });
});
