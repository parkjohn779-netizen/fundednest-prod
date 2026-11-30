import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { RuleViolation } from '../../src/models/RuleViolation';
import { Trade } from '../../src/models/Trade';
import { User } from '../../src/models/User';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { RuleEngineService } from '../../src/modules/rule-engine/ruleEngine.service';

async function seedFundedAccount(accountKind: 'instant_funding' | 'live', overrides: Record<string, unknown> = {}) {
  const user = await User.create({
    fullName: 'Instant Trader',
    email: `instant-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
    isEmailVerified: true,
  });
  const scalingCycleStartAt = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: `FN-INST-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `inst-login-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingPasswordHash: 'hash',
    accountKind,
    challengeType: 'instant_funding',
    ruleSetKey: 'standard',
    ruleSet: buildRuleSet('standard', accountKind),
    accountSize: 50000,
    initialBalance: 50000,
    balance: 51000,
    equity: 51000,
    highestEquity: 51000,
    dayStartEquity: 51000,
    dayStartDate: new Date().toISOString().slice(0, 10),
    phaseStartBalance: 50000,
    phaseStartedAt: scalingCycleStartAt,
    phase: 'funded',
    status: 'active',
    payoutEligible: true,
    profitSplit: 80,
    scalingCycleStartAt,
    scalingCycleStartBalance: 50000,
    ...overrides,
  });
  return { user, account };
}

async function seedCloseTrade(accountId: Types.ObjectId, userId: Types.ObjectId, pnl: number, createdAt: Date) {
  const trade = await Trade.create({
    tradingAccountId: accountId,
    userId,
    positionId: new Types.ObjectId(),
    symbol: 'EURUSD',
    side: 'buy',
    action: 'close',
    lotSize: 1,
    price: 1.1,
    pnl,
    balanceAfter: 50000 + pnl,
    equityAfter: 50000 + pnl,
  });
  // Trade.updateOne (Mongoose query middleware) silently no-ops on createdAt
  // - the timestamps option makes it immutable to query-level updates, not
  // just document.save(). Bypass Mongoose entirely via the raw collection
  // driver, same technique used elsewhere in this suite to backdate
  // timestamp fields for testing.
  await Trade.collection.updateOne({ _id: trade._id }, { $set: { createdAt } });
}

describe('Instant Funding / Live consistency rule (funded accounts)', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });

  it('the ruleSet carries a real, enforced 10% consistency limit', async () => {
    const { account } = await seedFundedAccount('instant_funding');
    expect(account.ruleSet.consistencyRulePercent).toBe(10);
  });

  it('records a warning-level violation when one day exceeds 10% of the scaling cycle\'s profit, without breaching the account', async () => {
    const { user, account } = await seedFundedAccount('instant_funding', { scalingCycleStartAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000) });
    // A 10% limit needs ceil(100/10) = 10 profitable days before compliance
    // is arithmetically possible at all, so the lopsidedness has to be shown
    // across at least that many days. With fewer, the rule is not yet
    // assessable and firing would only mean "has not traded enough days".
    // Here: one $900 day against nine $100 days = 50% on the best day.
    await seedCloseTrade(account._id, user._id, 900, new Date(Date.now() - 10 * 24 * 60 * 60 * 1000));
    for (let i = 0; i < 9; i++) {
      await seedCloseTrade(account._id, user._id, 100, new Date(Date.now() - (i + 1) * 24 * 60 * 60 * 1000));
    }

    await RuleEngineService.evaluateAccount(String(account._id));

    const violation = await RuleViolation.findOne({ tradingAccountId: account._id, type: 'consistency_rule' });
    expect(violation).not.toBeNull();
    expect(violation!.severity).toBe('warning');

    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.status).toBe('active');
    expect(persisted!.phase).toBe('funded');
  });

  it('does not violate when profit is spread evenly across enough days', async () => {
    // scalingCycleStartAt needs to predate all 12 backdated trades below,
    // or the earliest ones fall outside the window and skew the remaining
    // days' shares upward.
    const { user, account } = await seedFundedAccount('instant_funding', { scalingCycleStartAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000) });
    // 12 equal days -> each is ~8.3% of the total, under the 10% limit.
    for (let i = 0; i < 12; i++) {
      await seedCloseTrade(account._id, user._id, 100, new Date(Date.now() - (i + 1) * 24 * 60 * 60 * 1000));
    }

    await RuleEngineService.evaluateAccount(String(account._id));

    const violation = await RuleViolation.findOne({ tradingAccountId: account._id, type: 'consistency_rule' });
    expect(violation).toBeNull();
  });

  it('does not apply to two_step accounts even once funded', async () => {
    const { user, account } = await seedFundedAccount('instant_funding', {
      accountKind: 'two_step',
      challengeType: 'two_step',
      ruleSet: buildRuleSet('standard', 'two_step'),
    });
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const yesterday = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);
    await seedCloseTrade(account._id, user._id, 900, twoDaysAgo);
    await seedCloseTrade(account._id, user._id, 100, yesterday);

    await RuleEngineService.evaluateAccount(String(account._id));

    const violation = await RuleViolation.findOne({ tradingAccountId: account._id, type: 'consistency_rule' });
    expect(violation).toBeNull();
  });

  it('a recorded consistency violation disqualifies that month\'s scale-up', async () => {
    const { user, account } = await seedFundedAccount('instant_funding', {
      scalingCycleStartAt: new Date(Date.now() - 32 * 24 * 60 * 60 * 1000),
      scalingCycleStartBalance: 40000,
      balance: 50000,
      equity: 50000,
    });
    // Spread across ten profitable days so the 10% rule is assessable, with
    // one day carrying most of the profit so it genuinely violates.
    await seedCloseTrade(account._id, user._id, 9000, new Date(Date.now() - 10 * 24 * 60 * 60 * 1000));
    for (let i = 0; i < 9; i++) {
      await seedCloseTrade(account._id, user._id, 1000 / 9, new Date(Date.now() - (i + 1) * 24 * 60 * 60 * 1000));
    }

    await RuleEngineService.evaluateAccount(String(account._id));
    await RuleEngineService.evaluateScaling(String(account._id));

    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.scalingLevel).toBe(0);
  });
});
