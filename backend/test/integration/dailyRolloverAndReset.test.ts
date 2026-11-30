import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { Trade } from '../../src/models/Trade';
import { User } from '../../src/models/User';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { applySwapForAccount } from '../../src/jobs/dailyRollover.job';
import { AccountsService } from '../../src/modules/accounts/accounts.service';
import { getSymbolSpec } from '../../src/modules/market-data/symbols';

async function seedAccountWithOpenPosition() {
  const user = await User.create({
    fullName: 'Rollover Trader',
    email: `rollover-${Date.now()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
    isEmailVerified: true,
  });
  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: `FN-ROLL-${Date.now()}`,
    tradingLogin: `roll-login-${Date.now()}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: buildRuleSet('standard', 'two_step'),
    accountSize: 10000,
    initialBalance: 10000,
    balance: 10000,
    equity: 10000,
    highestEquity: 10000,
    dayStartEquity: 10000,
    dayStartDate: new Date().toISOString().slice(0, 10),
    phaseStartBalance: 10000,
    phase: 'phase_1',
    status: 'active',
  });
  await Position.create({
    tradingAccountId: account._id,
    userId: user._id,
    symbol: 'EURUSD',
    side: 'buy',
    orderType: 'market',
    status: 'open',
    lotSize: 1,
    openPrice: 1.1,
    openedAt: new Date(),
  });
  return account;
}

// A Thursday, so the Wednesday triple-swap multiplier stays out of the math.
const THURSDAY = new Date('2026-01-08T12:00:00Z');

describe('daily rollover swap idempotency', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    vi.restoreAllMocks();
    vi.spyOn(marketDataService, 'getQuote').mockReturnValue({ symbol: 'EURUSD', bid: 1.0999, ask: 1.1001, timestamp: Date.now() });
    vi.spyOn(marketDataService, 'getFreshQuote').mockReturnValue({ symbol: 'EURUSD', bid: 1.0999, ask: 1.1001, timestamp: Date.now() });
  });

  it('charges each position exactly once per day even if the sweep runs twice (job retry / double delivery)', async () => {
    const account = await seedAccountWithOpenPosition();
    const spec = getSymbolSpec('EURUSD');
    const expectedCharge = spec.pipSize * spec.contractSize * 1 * 1.5; // $15/day, 1 lot

    await applySwapForAccount(String(account._id), THURSDAY);
    await applySwapForAccount(String(account._id), THURSDAY);

    const swapTrades = await Trade.countDocuments({ tradingAccountId: account._id, action: 'swap' });
    expect(swapTrades).toBe(1);

    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.balance).toBeCloseTo(10000 - expectedCharge, 5);
  });
});

describe('account reset clears terminal-state leftovers', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('applyResetPurchase clears breach fields and funded/scaling state, not just balances', async () => {
    const account = await seedAccountWithOpenPosition();
    await TradingAccount.updateOne(
      { _id: account._id },
      {
        $set: {
          status: 'breached',
          breachedAt: new Date(),
          breachReason: 'daily_loss_breach',
          phase: 'funded',
          payoutEligible: true,
          fundedAt: new Date(),
          passedAt: new Date(),
          scalingLevel: 2,
          scalingCycleStartAt: new Date(),
          scalingCycleStartBalance: 12000,
          balance: 9000,
          equity: 9000,
        },
      },
    );

    const reset = await AccountsService.applyResetPurchase(String(account._id));

    expect(reset.status).toBe('active');
    expect(reset.phase).toBe('phase_1');
    expect(reset.balance).toBe(10000);
    expect(reset.breachedAt).toBeUndefined();
    expect(reset.breachReason).toBeUndefined();
    expect(reset.fundedAt).toBeUndefined();
    expect(reset.passedAt).toBeUndefined();
    expect(reset.payoutEligible).toBe(false);
    expect(reset.scalingLevel).toBe(0);
    expect(reset.scalingCycleStartAt).toBeUndefined();
    expect(reset.scalingCycleStartBalance).toBeUndefined();
  });
});
