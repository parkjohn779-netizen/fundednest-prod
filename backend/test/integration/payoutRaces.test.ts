import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Payout } from '../../src/models/Payout';
import { User } from '../../src/models/User';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { AuthPayload } from '../../src/common/types/express';

const STAFF_ID = String(new Types.ObjectId());

async function seedFundedAccount(balance: number) {
  const user = await User.create({
    fullName: 'Payout Trader',
    email: `payout-${Date.now()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
    isEmailVerified: true, kycStatus: 'approved',
  });
  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: `FN-PAYOUT-${Date.now()}`,
    tradingLogin: `payout-login-${Date.now()}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: { ...buildRuleSet('standard', 'two_step'), minTradingDays: 0 },
    accountSize: 10000,
    initialBalance: 10000,
    balance,
    equity: balance,
    highestEquity: balance,
    dayStartEquity: balance,
    dayStartDate: new Date().toISOString().slice(0, 10),
    phaseStartBalance: 10000,
    phase: 'funded',
    status: 'active',
    payoutEligible: true,
    profitSplit: 80,
  });
  const auth: AuthPayload = { sub: String(user._id), role: 'trader', email: 'payout@example.com', tokenVersion: 0 };
  return { user, account, auth };
}

describe('PayoutService money-gate hardening', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('two concurrent payout requests produce exactly one payout, not two that jointly exceed available profit', async () => {
    // balance 10,800 - initial 10,000 - 5% reserve (500) = 300 available.
    const { account, auth } = await seedFundedAccount(10800);

    const results = await Promise.allSettled([
      PayoutService.requestPayout(String(account._id), 250, 'bank', 'ACC-1', auth),
      PayoutService.requestPayout(String(account._id), 250, 'bank', 'ACC-1', auth),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);
    expect(await Payout.countDocuments({ tradingAccountId: account._id })).toBe(1);
  });

  it('markPaid refuses an approved payout that no longer fits available profit (the final money gate)', async () => {
    // Available profit is 300; an approved payout of 400 (however it got
    // there - a slipped-through duplicate, a balance drop after approval)
    // must be stopped at the pay step, the last point before money moves.
    const { user, account } = await seedFundedAccount(10800);
    const payout = await Payout.create({
      userId: user._id,
      tradingAccountId: account._id,
      requestedAmount: 400,
      profitSplitPercent: 80,
      traderShare: 320,
      firmShare: 80,
      equityAtRequest: 10800,
      status: 'approved',
      payoutMethod: 'bank',
      payoutDestination: 'ACC-1',
    });

    await expect(PayoutService.markPaid(String(payout._id), STAFF_ID, 'UTR-1')).rejects.toThrow(/no longer fits/);
    expect((await Payout.findById(payout._id))!.status).toBe('approved'); // untouched, re-reviewable
  });

  it('markPaid pays a payout that fits, exactly once even when double-invoked', async () => {
    const { user, account } = await seedFundedAccount(10800);
    const payout = await Payout.create({
      userId: user._id,
      tradingAccountId: account._id,
      requestedAmount: 200,
      profitSplitPercent: 80,
      traderShare: 160,
      firmShare: 40,
      equityAtRequest: 10800,
      status: 'approved',
      payoutMethod: 'bank',
      payoutDestination: 'ACC-1',
    });

    const results = await Promise.allSettled([
      PayoutService.markPaid(String(payout._id), STAFF_ID, 'UTR-1'),
      PayoutService.markPaid(String(payout._id), STAFF_ID, 'UTR-1'),
    ]);

    // The approved->paid CAS lets exactly one through; the loser gets the
    // clean "only approved payouts" rejection instead of double-running the
    // paid side effects.
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);
    expect((await Payout.findById(payout._id))!.status).toBe('paid');
  });
});
