import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { Trade } from '../../src/models/Trade';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { closePositionAtomic } from '../../src/modules/trading/closePositionCore';

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);
afterEach(() => vi.restoreAllMocks());

async function seed() {
  const account = await TradingAccount.create({
    userId: new Types.ObjectId(), accountNumber: 'TX-1', tradingLogin: 'tx-1', tradingPasswordHash: 'x', accountKind: 'two_step', challengeType: 'two_step',
    ruleSetKey: 'standard', ruleSet: buildRuleSet('standard', 'two_step'), accountSize: 100000, initialBalance: 100000, balance: 100000, equity: 100000,
    highestEquity: 100000, dayStartEquity: 100000, dayStartDate: '2026-11-02', phaseStartBalance: 100000,
  });
  const position = await Position.create({ tradingAccountId: account._id, userId: account.userId, symbol: 'BTCUSD', side: 'buy', orderType: 'market', status: 'open', lotSize: 0.01, openPrice: 100000, openedAt: new Date() });
  vi.spyOn(marketDataService, 'getFreshQuote').mockReturnValue({ symbol: 'BTCUSD', bid: 101000, ask: 101000, timestamp: Date.now() });
  return { account, position };
}

describe('settling a close', () => {
  it('commits position, balance and trade record together', async () => {
    const { account, position } = await seed();
    await closePositionAtomic(String(position._id), 'manual');

    expect((await Position.findById(position._id))?.status).toBe('closed');
    expect((await TradingAccount.findById(account._id))!.balance).toBeGreaterThan(100000);
    expect(await Trade.countDocuments({ positionId: position._id, action: 'close' })).toBe(1);
  });

  it('rolls everything back if a write fails part-way, so the close can simply be retried', async () => {
    const { account, position } = await seed();
    const create = vi.spyOn(Trade, 'create').mockRejectedValueOnce(new Error('simulated crash after the balance credit'));

    await expect(closePositionAtomic(String(position._id), 'manual')).rejects.toThrow(/simulated crash/);
    expect((await Position.findById(position._id))?.status).toBe('open');
    expect((await TradingAccount.findById(account._id))?.balance).toBe(100000);

    create.mockRestore();
    expect(await closePositionAtomic(String(position._id), 'manual')).not.toBeNull();
    expect((await Position.findById(position._id))?.status).toBe('closed');
  });
});
