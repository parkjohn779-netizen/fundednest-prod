import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { ExecutionService } from '../../src/modules/trading/execution.service';
import { FraudEngineService } from '../../src/modules/fraud-engine/fraudEngine.service';
import type { AuthPayload } from '../../src/common/types/express';

function fakeQuote(bid: number, ask: number) {
  return { symbol: '', bid, ask, timestamp: Date.now() };
}

function traderAuth(userId: Types.ObjectId): AuthPayload {
  return { sub: String(userId), role: 'trader', email: 'trader@example.com', tokenVersion: 0 };
}

async function seedAccount(ruleSetOverrides: Record<string, unknown> = {}) {
  const userId = new Types.ObjectId();
  const account = await TradingAccount.create({
    userId,
    accountNumber: `FN-HEDGE-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `login-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: { ...buildRuleSet('standard', 'two_step'), lotSizeConsistency: false, ...ruleSetOverrides },
    accountSize: 100000,
    initialBalance: 100000,
    balance: 100000,
    equity: 100000,
    highestEquity: 100000,
    dayStartEquity: 100000,
    dayStartDate: new Date().toISOString().slice(0, 10),
    phaseStartBalance: 100000,
    phase: 'phase_1',
    status: 'active',
  });
  return { userId, account };
}

function place(accountId: unknown, userId: Types.ObjectId, side: 'buy' | 'sell', opts: Record<string, unknown> = {}) {
  return ExecutionService.placeOrder(
    { tradingAccountId: String(accountId), symbol: 'EURUSD', side, orderType: 'market', lotSize: 0.1, ...opts },
    { ip: '127.0.0.1', deviceFingerprint: 'test' },
    traderAuth(userId),
  );
}

describe('Hedging rule', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    vi.restoreAllMocks();
    vi.spyOn(marketDataService, 'getFreshQuote').mockReturnValue(fakeQuote(1.14, 1.1402));
    vi.spyOn(FraudEngineService, 'evaluateUser').mockResolvedValue(undefined as never);
  });

  it('new rule-set templates prohibit hedging', () => {
    expect(buildRuleSet('standard', 'two_step').hedgingAllowed).toBe(false);
    expect(buildRuleSet('vip', 'one_step').hedgingAllowed).toBe(false);
  });

  it('rejects an opposite-direction market order in the same symbol with HEDGING_NOT_ALLOWED', async () => {
    const { userId, account } = await seedAccount();
    await place(account._id, userId, 'buy');

    await expect(place(account._id, userId, 'sell')).rejects.toMatchObject({ code: 'HEDGING_NOT_ALLOWED' });

    const positions = await Position.find({ tradingAccountId: account._id, status: 'open' });
    expect(positions).toHaveLength(1);
  });

  it('a resting opposite pending order also blocks - a hedge with a fuse is still a hedge', async () => {
    const { userId, account } = await seedAccount();
    await place(account._id, userId, 'sell', { orderType: 'limit', lotSize: 0.1, requestedPrice: 1.15 });

    await expect(place(account._id, userId, 'buy')).rejects.toMatchObject({ code: 'HEDGING_NOT_ALLOWED' });
  });

  it('same-direction stacking and different symbols remain allowed', async () => {
    const { userId, account } = await seedAccount();
    await place(account._id, userId, 'buy');
    const second = await place(account._id, userId, 'buy');
    expect(second.status).toBe('open');

    vi.spyOn(marketDataService, 'getFreshQuote').mockReturnValue(fakeQuote(1.34, 1.3402));
    const other = await ExecutionService.placeOrder(
      { tradingAccountId: String(account._id), symbol: 'GBPUSD', side: 'sell', orderType: 'market', lotSize: 0.1 },
      { ip: '127.0.0.1', deviceFingerprint: 'test' },
      traderAuth(userId),
    );
    expect(other.status).toBe('open');
  });

  it('simultaneous opposite submissions serialize through the account mutex - exactly one wins', async () => {
    const { userId, account } = await seedAccount();

    const results = await Promise.allSettled([place(account._id, userId, 'buy'), place(account._id, userId, 'sell')]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const positions = await Position.find({ tradingAccountId: account._id, status: 'open' });
    expect(positions).toHaveLength(1);
  });

  it('legacy accounts without the field can still hedge - purchased terms preserved', async () => {
    const { userId, account } = await seedAccount({ hedgingAllowed: undefined });
    await place(account._id, userId, 'buy');

    const opposite = await place(account._id, userId, 'sell');
    expect(opposite.status).toBe('open');
  });
});
