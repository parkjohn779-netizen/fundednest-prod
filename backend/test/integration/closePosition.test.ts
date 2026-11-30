import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { closePositionAtomic } from '../../src/modules/trading/closePositionCore';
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

  const position = await Position.create({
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

  return { account, position };
}

describe('closePositionAtomic - cross-pair conversion staleness', () => {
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

  it('refuses to close (does not settle PnL) when the currency-conversion quote is stale/absent, even though the primary quote is fresh', async () => {
    const { account, position } = await seedAccountWithOpenPosition('EURJPY', 'buy', 160);

    vi.spyOn(marketDataService, 'getFreshQuote').mockImplementation((symbol: string) => {
      if (symbol === 'EURJPY') return fakeQuote(165, 165.02);
      return undefined; // JPYUSD / USDJPY both unavailable
    });

    const outcome = await closePositionAtomic(String(position._id), 'manual');

    expect(outcome).toBeNull();
    const stillOpen = await Position.findById(position._id);
    expect(stillOpen!.status).toBe('open');
    const untouchedAccount = await TradingAccount.findById(account._id);
    expect(untouchedAccount!.balance).toBe(10000);
  });

  it('closes and settles the correct (non-1) rate when the currency-conversion quote is fresh', async () => {
    const { account, position } = await seedAccountWithOpenPosition('EURJPY', 'buy', 160);
    const spec = getSymbolSpec('EURJPY');

    vi.spyOn(marketDataService, 'getFreshQuote').mockImplementation((symbol: string) => {
      if (symbol === 'EURJPY') return fakeQuote(165, 165.02);
      if (symbol === 'USDJPY') return fakeQuote(150, 150.02);
      return undefined;
    });

    const outcome = await closePositionAtomic(String(position._id), 'manual');

    expect(outcome).not.toBeNull();
    const expectedRate = 1 / 150.01;
    const expectedPnl = computePnl('buy', 160, 165, 1, spec.contractSize, expectedRate);
    expect(outcome!.pnl).toBeCloseTo(expectedPnl, 5);

    const closed = await Position.findById(position._id);
    expect(closed!.status).toBe('closed');
    const settledAccount = await TradingAccount.findById(account._id);
    // Commission is subtracted too, so just confirm the balance moved by
    // approximately the expected PnL rather than an exact match to a
    // second commission calculation duplicated here.
    expect(settledAccount!.balance).toBeGreaterThan(account.balance + expectedPnl - 10);
    expect(settledAccount!.balance).toBeLessThan(account.balance + expectedPnl);
  });
});
