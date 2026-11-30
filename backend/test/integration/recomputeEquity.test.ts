import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { ExecutionService } from '../../src/modules/trading/execution.service';
import { computePnl } from '../../src/modules/trading/pnl.util';
import { getSymbolSpec } from '../../src/modules/market-data/symbols';

function fakeQuote(bid: number, ask: number) {
  return { symbol: '', bid, ask, timestamp: Date.now() };
}

async function seedAccountWithOpenPosition(symbol: string, side: 'buy' | 'sell', openPrice: number) {
  const userId = new Types.ObjectId();
  const account = await TradingAccount.create({
    userId,
    accountNumber: `FN-TEST-${Date.now()}`,
    tradingLogin: `login-${Date.now()}`,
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
    phase: 'funded',
    status: 'active',
  });

  await Position.create({
    tradingAccountId: account._id,
    userId,
    symbol,
    side,
    orderType: 'market',
    status: 'open',
    lotSize: 1,
    openPrice,
    openedAt: new Date(),
  });

  return account;
}

describe('ExecutionService.recomputeEquity - cross-pair conversion staleness', () => {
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

  it('excludes a cross-pair position from equity when its currency-conversion quote is stale/absent - not a guessed rate', async () => {
    const account = await seedAccountWithOpenPosition('EURJPY', 'buy', 160);

    // The position's own price is fresh; the JPY conversion leg is not.
    vi.spyOn(marketDataService, 'getFreshQuote').mockImplementation((symbol: string) => {
      if (symbol === 'EURJPY') return fakeQuote(165, 165.02);
      return undefined; // JPYUSD / USDJPY both unavailable
    });

    const floatingPnl = await ExecutionService.recomputeEquity(await TradingAccount.findById(account._id).then((a) => a!));

    // The position's PnL is omitted entirely, not computed at rate=1.
    expect(floatingPnl).toBe(0);
    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.equity).toBe(account.balance);
  });

  it('includes a cross-pair position in equity when its currency-conversion quote is fresh, using the real rate (not 1)', async () => {
    const account = await seedAccountWithOpenPosition('EURJPY', 'buy', 160);
    const spec = getSymbolSpec('EURJPY');

    vi.spyOn(marketDataService, 'getFreshQuote').mockImplementation((symbol: string) => {
      if (symbol === 'EURJPY') return fakeQuote(165, 165.02);
      if (symbol === 'USDJPY') return fakeQuote(150, 150.02);
      return undefined;
    });

    const floatingPnl = await ExecutionService.recomputeEquity(await TradingAccount.findById(account._id).then((a) => a!));

    const expectedRate = 1 / 150.01;
    const expectedPnl = computePnl('buy', 160, 165, 1, spec.contractSize, expectedRate);
    expect(floatingPnl).toBeCloseTo(expectedPnl, 5);
    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.equity).toBeCloseTo(account.balance + expectedPnl, 5);
    // Sanity: the real rate is nowhere near 1 (JPY), so this genuinely
    // exercises the conversion, not a coincidental no-op.
    expect(expectedRate).toBeLessThan(0.01);
  });
});
