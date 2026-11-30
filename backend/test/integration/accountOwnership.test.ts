import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { TradingAccount } from '../../src/models/TradingAccount';
import { ExecutionService } from '../../src/modules/trading/execution.service';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { AuthPayload } from '../../src/common/types/express';

beforeAll(async () => {
  await startTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

afterEach(async () => {
  await clearTestDb();
});

function authFor(userId: string, role: AuthPayload['role'] = 'trader'): AuthPayload {
  return { sub: userId, role, email: 'x@example.com', tokenVersion: 0 };
}

async function seedFundedAccount() {
  const owner = await User.create({ fullName: 'Owner Trader', email: 'owner@example.com', isEmailVerified: true, kycStatus: 'approved', passwordHash: 'x', role: 'trader' });
  const attacker = await User.create({ fullName: 'Other Trader', email: 'attacker@example.com', passwordHash: 'x', role: 'trader' });
  const admin = await User.create({ fullName: 'Admin', email: 'admin2@example.com', passwordHash: 'x', role: 'admin' });

  const account = await TradingAccount.create({
    userId: owner._id,
    accountNumber: 'FN-OWNERSHIP1',
    tradingLogin: 'TRD00000099',
    tradingPasswordHash: 'x',
    accountKind: 'live',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: { ...buildRuleSet('standard', 'two_step'), minTradingDays: 0 },
    accountSize: 10000,
    initialBalance: 10000,
    balance: 10550,
    equity: 10550,
    highestEquity: 10550,
    dayStartEquity: 10550,
    dayStartDate: '2026-01-01',
    phaseStartBalance: 10000,
    phase: 'funded',
    status: 'active',
    payoutEligible: true,
    profitSplit: 80,
  });

  return { owner, attacker, admin, account };
}

describe('trading account ownership guard', () => {
  it('rejects placing an order on another trader\'s account', async () => {
    const { attacker, account } = await seedFundedAccount();

    await expect(
      ExecutionService.placeOrder(
        { tradingAccountId: String(account._id), symbol: 'EURUSD', side: 'buy', orderType: 'market', lotSize: 0.1 },
        {},
        authFor(String(attacker._id)),
      ),
    ).rejects.toThrow('Trading account not found');
  });

  it('allows the owner to place an order on their own account', async () => {
    const { owner, account } = await seedFundedAccount();

    // No live quote seeded, so this fails downstream at fillMarketOrder rather
    // than at the ownership check - the guard has already passed by then.
    await expect(
      ExecutionService.placeOrder(
        { tradingAccountId: String(account._id), symbol: 'EURUSD', side: 'buy', orderType: 'market', lotSize: 0.1 },
        {},
        authFor(String(owner._id)),
      ),
    ).rejects.not.toThrow('Trading account not found');
  });

  it('allows staff roles to bypass the ownership check', async () => {
    const { admin, account } = await seedFundedAccount();

    await expect(
      ExecutionService.placeOrder(
        { tradingAccountId: String(account._id), symbol: 'EURUSD', side: 'buy', orderType: 'market', lotSize: 0.1 },
        {},
        authFor(String(admin._id), 'admin'),
      ),
    ).rejects.not.toThrow('Trading account not found');
  });

  it('rejects a payout request submitted against another trader\'s account', async () => {
    const { attacker, account } = await seedFundedAccount();

    await expect(
      PayoutService.requestPayout(String(account._id), 50, 'bank_transfer', 'some bank details', authFor(String(attacker._id))),
    ).rejects.toThrow('Trading account not found');
  });

  it('allows the owner to request a payout from their own account', async () => {
    const { owner, account } = await seedFundedAccount();

    const payout = await PayoutService.requestPayout(String(account._id), 50, 'bank_transfer', 'some bank details', authFor(String(owner._id)));
    expect(payout.requestedAmount).toBe(50);
  });
});
