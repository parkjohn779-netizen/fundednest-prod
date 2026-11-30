import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { ExecutionService } from '../../src/modules/trading/execution.service';
import { AppError } from '../../src/common/errors/AppError';
import type { AuthPayload } from '../../src/common/types/express';

function fakeQuote(bid: number, ask: number) {
  return { symbol: '', bid, ask, timestamp: Date.now() };
}

function traderAuth(userId: Types.ObjectId): AuthPayload {
  return { sub: String(userId), role: 'trader', email: 'trader@example.com', tokenVersion: 0 };
}

function adminAuth(): AuthPayload {
  return { sub: String(new Types.ObjectId()), role: 'admin', email: 'admin@example.com', tokenVersion: 0 };
}

async function seedAccountWithPosition(openedSecondsAgo: number, ruleSetOverrides: Record<string, unknown> = {}) {
  const userId = new Types.ObjectId();
  const account = await TradingAccount.create({
    userId,
    accountNumber: `FN-HOLD-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `login-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: { ...buildRuleSet('standard', 'two_step'), ...ruleSetOverrides },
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

  const position = await Position.create({
    tradingAccountId: account._id,
    userId,
    symbol: 'EURUSD',
    side: 'buy',
    orderType: 'market',
    status: 'open',
    lotSize: 0.5,
    openPrice: 1.14,
    openedAt: new Date(Date.now() - openedSecondsAgo * 1000),
  });

  return { userId, account, position };
}

describe('Minimum holding period (positionExitPolicy via closePosition)', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    vi.restoreAllMocks();
    vi.spyOn(marketDataService, 'getFreshQuote').mockReturnValue(fakeQuote(1.145, 1.1452));
  });

  it('new accounts get minimumHoldingSeconds=120 from the standard rule set', () => {
    expect(buildRuleSet('standard', 'two_step').minimumHoldingSeconds).toBe(120);
    expect(buildRuleSet('vip', 'one_step').minimumHoldingSeconds).toBe(120);
    expect(buildRuleSet('standard', 'live').minimumHoldingSeconds).toBe(120);
  });

  it('rejects a manual close before 120 seconds with a structured countdown payload', async () => {
    const { userId, position } = await seedAccountWithPosition(30);

    let thrown: AppError | null = null;
    try {
      await ExecutionService.closePosition(String(position._id), 'manual', traderAuth(userId));
    } catch (err) {
      thrown = err as AppError;
    }

    expect(thrown).not.toBeNull();
    expect(thrown!.code).toBe('POSITION_MINIMUM_HOLDING_PERIOD_ACTIVE');
    const details = thrown!.details as { secondsRemaining: number; earliestCloseAt: string; minimumHoldingSeconds: number };
    expect(details.minimumHoldingSeconds).toBe(120);
    expect(details.secondsRemaining).toBeGreaterThan(80);
    expect(details.secondsRemaining).toBeLessThanOrEqual(90);

    const stillOpen = await Position.findById(position._id);
    expect(stillOpen!.status).toBe('open');
  });

  it('rejects a PARTIAL close before 120 seconds - the 5-lots-close-4.9 bypass', async () => {
    const { userId, position } = await seedAccountWithPosition(10);

    await expect(
      ExecutionService.closePosition(String(position._id), 'manual', traderAuth(userId), 0.4),
    ).rejects.toMatchObject({ code: 'POSITION_MINIMUM_HOLDING_PERIOD_ACTIVE' });

    const stillOpen = await Position.findById(position._id);
    expect(stillOpen!.lotSize).toBe(0.5);
  });

  it('allows a manual close once 120 seconds have elapsed', async () => {
    const { userId, position } = await seedAccountWithPosition(121);

    const closed = await ExecutionService.closePosition(String(position._id), 'manual', traderAuth(userId));
    expect(closed.status).toBe('closed');
  });

  it('system exits (stop loss) are exempt regardless of age - risk liquidation always wins', async () => {
    const { userId, position } = await seedAccountWithPosition(5);

    const closed = await ExecutionService.closePosition(String(position._id), 'sl', traderAuth(userId));
    expect(closed.status).toBe('closed');
    expect(closed.closeReason).toBe('sl');
  });

  it('staff closes are exempt so support/risk can always flatten an account', async () => {
    const { position } = await seedAccountWithPosition(5);

    const closed = await ExecutionService.closePosition(String(position._id), 'manual', adminAuth());
    expect(closed.status).toBe('closed');
  });

  it('legacy accounts without the field in their rule-set snapshot are exempt - no retroactive tightening', async () => {
    const { userId, position } = await seedAccountWithPosition(5, { minimumHoldingSeconds: undefined });

    const closed = await ExecutionService.closePosition(String(position._id), 'manual', traderAuth(userId));
    expect(closed.status).toBe('closed');
  });

  it('an explicit 0 disables the rule for that account', async () => {
    const { userId, position } = await seedAccountWithPosition(5, { minimumHoldingSeconds: 0 });

    const closed = await ExecutionService.closePosition(String(position._id), 'manual', traderAuth(userId));
    expect(closed.status).toBe('closed');
  });
});
