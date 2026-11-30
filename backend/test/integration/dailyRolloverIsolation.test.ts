import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { runDailyRolloverSweep } from '../../src/jobs/dailyRollover.job';
import { dayKeyFromDate } from '../../src/modules/rule-engine/tradingDays.rules';
import * as quoteConversion from '../../src/modules/trading/quoteConversion';

async function seedAccount(overrides: Record<string, unknown> = {}) {
  const userId = new Types.ObjectId();
  return TradingAccount.create({
    userId,
    accountNumber: `FN-ROLL-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `login-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: buildRuleSet('standard', 'two_step'),
    accountSize: 10000,
    initialBalance: 10000,
    balance: 10000,
    equity: 10050,
    highestEquity: 10050,
    dayStartEquity: 9000,
    dayStartDate: '2026-07-22',
    phaseStartBalance: 10000,
    phase: 'phase_1',
    status: 'active',
    ...overrides,
  });
}

describe('runDailyRolloverSweep step isolation', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    vi.restoreAllMocks();
  });

  // Regression for the 22-night production incident: an account holding a
  // JPY-cross position had its swap charge throw every night, and the
  // shared try/catch skipped its BASELINE rollover too - freezing its
  // daily-loss baseline at 2026-07-22 until the reconciliation worker's
  // first sweep caught it. Swap failure must never block the baseline.
  it('still rolls the daily baseline when swap charging throws for that account', async () => {
    const account = await seedAccount();
    // An open position with a conversion path that explodes mid-swap.
    await Position.create({
      tradingAccountId: account._id,
      userId: account.userId,
      symbol: 'GBPJPY',
      side: 'buy',
      orderType: 'market',
      status: 'open',
      lotSize: 0.1,
      openPrice: 218,
      openedAt: new Date(),
    });
    vi.spyOn(quoteConversion, 'getQuoteCurrencyToUsdRate').mockImplementation(() => {
      throw new Error('Unsupported symbol: JPYUSD');
    });

    await runDailyRolloverSweep();

    const rolled = await TradingAccount.findById(account._id);
    expect(rolled!.dayStartDate).toBe(dayKeyFromDate(new Date()));
    expect(rolled!.dayStartEquity).toBe(10050);
  });

  it('one account failing does not stop later accounts from rolling over', async () => {
    const broken = await seedAccount();
    await Position.create({
      tradingAccountId: broken._id,
      userId: broken.userId,
      symbol: 'GBPJPY',
      side: 'buy',
      orderType: 'market',
      status: 'open',
      lotSize: 0.1,
      openPrice: 218,
      openedAt: new Date(),
    });
    const healthy = await seedAccount();
    vi.spyOn(quoteConversion, 'getQuoteCurrencyToUsdRate').mockImplementation(() => {
      throw new Error('boom');
    });

    await runDailyRolloverSweep();

    const rolledHealthy = await TradingAccount.findById(healthy._id);
    expect(rolledHealthy!.dayStartDate).toBe(dayKeyFromDate(new Date()));
  });
});
