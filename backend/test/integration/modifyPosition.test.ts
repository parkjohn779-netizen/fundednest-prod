import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { ExecutionService } from '../../src/modules/trading/execution.service';
import type { AuthPayload } from '../../src/common/types/express';

function fakeQuote(bid: number, ask: number) {
  return { symbol: '', bid, ask, timestamp: Date.now() };
}

function authFor(userId: Types.ObjectId): AuthPayload {
  return { sub: String(userId), role: 'trader', email: 'trader@example.com', tokenVersion: 0 };
}

async function seedAccount() {
  const userId = new Types.ObjectId();
  const account = await TradingAccount.create({
    userId,
    accountNumber: `FN-MODIFY-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `login-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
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
  return { userId, account };
}

async function seedPendingOrder(account: { _id: unknown }, userId: Types.ObjectId, overrides: Record<string, unknown> = {}) {
  return Position.create({
    tradingAccountId: account._id,
    userId,
    symbol: 'EURUSD',
    side: 'buy',
    orderType: 'limit',
    status: 'pending',
    lotSize: 0.1,
    requestedPrice: 1.12,
    ...overrides,
  });
}

describe('ExecutionService.modifyPosition', () => {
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

  it('updates SL/TP on an open position against the live quote', async () => {
    const { userId, account } = await seedAccount();
    const position = await Position.create({
      tradingAccountId: account._id,
      userId,
      symbol: 'EURUSD',
      side: 'buy',
      orderType: 'market',
      status: 'open',
      lotSize: 0.1,
      openPrice: 1.14,
      openedAt: new Date(),
    });
    vi.spyOn(marketDataService, 'getFreshQuote').mockReturnValue(fakeQuote(1.14, 1.1402));

    const updated = await ExecutionService.modifyPosition(String(position._id), { stopLoss: 1.13, takeProfit: 1.16, trailingStopPips: null }, authFor(userId));

    expect(updated.stopLoss).toBe(1.13);
    expect(updated.takeProfit).toBe(1.16);
  });

  it('moves a pending order trigger price and re-validates the existing SL/TP against the new trigger', async () => {
    const { userId, account } = await seedAccount();
    const order = await seedPendingOrder(account, userId, { stopLoss: 1.11, takeProfit: 1.15 });

    const updated = await ExecutionService.modifyPosition(String(order._id), { requestedPrice: 1.13 }, authFor(userId));
    expect(updated.requestedPrice).toBe(1.13);
    expect(updated.status).toBe('pending');
    // Untouched SL/TP survive the trigger change.
    expect(updated.stopLoss).toBe(1.11);
    expect(updated.takeProfit).toBe(1.15);

    // Moving the trigger BELOW the existing stop loss would leave a buy
    // whose stop is above its own entry - must be rejected, not applied.
    await expect(ExecutionService.modifyPosition(String(order._id), { requestedPrice: 1.105 }, authFor(userId))).rejects.toThrow(/Stop loss/);
  });

  it('rejects a trigger-price change on an open position', async () => {
    const { userId, account } = await seedAccount();
    const position = await Position.create({
      tradingAccountId: account._id,
      userId,
      symbol: 'EURUSD',
      side: 'buy',
      orderType: 'market',
      status: 'open',
      lotSize: 0.1,
      openPrice: 1.14,
      openedAt: new Date(),
    });

    await expect(ExecutionService.modifyPosition(String(position._id), { requestedPrice: 1.13 }, authFor(userId))).rejects.toThrow(
      /Only a pending order/,
    );
  });

  it('rejects a trigger-price change whose margin the account could not support', async () => {
    const { userId, account } = await seedAccount();
    // 1 lot at ~1,000,000/unit with 1:100 leverage needs ~$1M margin - far
    // beyond this $10k account's equity.
    const order = await seedPendingOrder(account, userId, { lotSize: 1 });

    await expect(ExecutionService.modifyPosition(String(order._id), { requestedPrice: 1_000_000 }, authFor(userId))).rejects.toThrow(
      /Insufficient free margin/,
    );
  });

  it('fails cleanly (no silent rewrite) when the order fills or cancels mid-modify', async () => {
    const { userId, account } = await seedAccount();
    const order = await seedPendingOrder(account, userId);

    // Simulate fillPendingOrder winning the race between modifyPosition's
    // read and its status-gated write.
    const realFindById = Position.findById.bind(Position);
    vi.spyOn(Position, 'findById').mockImplementationOnce(((id: unknown) =>
      realFindById(id as string).then(async (doc) => {
        await Position.updateOne({ _id: id }, { $set: { status: 'open', openPrice: 1.12, openedAt: new Date() } });
        return doc;
      })) as typeof Position.findById);

    await expect(ExecutionService.modifyPosition(String(order._id), { requestedPrice: 1.125 }, authFor(userId))).rejects.toThrow(
      /just filled or cancelled/,
    );

    const persisted = await Position.findById(order._id);
    expect(persisted!.requestedPrice).toBe(1.12);
    expect(persisted!.status).toBe('open');
  });

  it('rejects a modify from a non-owner', async () => {
    const { userId, account } = await seedAccount();
    const order = await seedPendingOrder(account, userId);

    await expect(ExecutionService.modifyPosition(String(order._id), { requestedPrice: 1.13 }, authFor(new Types.ObjectId()))).rejects.toThrow();
  });
});
