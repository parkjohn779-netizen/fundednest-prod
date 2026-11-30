import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { ExecutionService } from '../../src/modules/trading/execution.service';
import { RuleEngineService } from '../../src/modules/rule-engine/ruleEngine.service';
import { FraudEngineService } from '../../src/modules/fraud-engine/fraudEngine.service';
import type { AuthPayload } from '../../src/common/types/express';

function fakeQuote(bid: number, ask: number) {
  return { symbol: '', bid, ask, timestamp: Date.now() };
}

function traderAuth(userId: Types.ObjectId): AuthPayload {
  return { sub: String(userId), role: 'trader', email: 'trader@example.com', tokenVersion: 0 };
}

async function seedAccount(ruleSetOverrides: Record<string, unknown> = {}, accountOverrides: Record<string, unknown> = {}) {
  const userId = new Types.ObjectId();
  const account = await TradingAccount.create({
    userId,
    accountNumber: `FN-EXPO-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `login-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    // lotSizeConsistency off: these tests intentionally place same-size
    // orders back-to-back, which is fine, but keeping the flag on would
    // write RuleViolation noise into every run.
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
    ...accountOverrides,
  });
  return { userId, account };
}

function placeEurusd(accountId: unknown, userId: Types.ObjectId, lots: number) {
  return ExecutionService.placeOrder(
    { tradingAccountId: String(accountId), symbol: 'EURUSD', side: 'buy', orderType: 'market', lotSize: lots },
    { ip: '127.0.0.1', deviceFingerprint: 'test' },
    traderAuth(userId),
  );
}

describe('Aggregate exposure limits', () => {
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
    // placeOrder launches a fire-and-forget fraud sweep; unstubbed, it can
    // outlive the suite and hit the DB after stopTestDb() disconnects,
    // surfacing as an unhandled-rejection warning in the run.
    vi.spyOn(FraudEngineService, 'evaluateUser').mockResolvedValue(undefined as never);
  });

  it('rejects a single order above the symbol cap even when under the account max lot', async () => {
    const { userId, account } = await seedAccount({ symbolMaxLots: { EURUSD: 2 }, maxLotSize: 4 });

    await expect(placeEurusd(account._id, userId, 3)).rejects.toThrow(/EURUSD maximum of 2/);
  });

  it('rejects the order that would take AGGREGATE symbol lots past the cap - the split-order bypass', async () => {
    const { userId, account } = await seedAccount({ symbolMaxLots: { EURUSD: 2 }, maxLotSize: 4 });

    await placeEurusd(account._id, userId, 1);
    await placeEurusd(account._id, userId, 1);
    // 2 lots open, cap 2 - the third 1-lot order must be rejected.
    await expect(placeEurusd(account._id, userId, 1)).rejects.toThrow(/aggregate maximum/);

    const open = await Position.find({ tradingAccountId: account._id, status: 'open' });
    expect(open.reduce((s, p) => s + p.lotSize, 0)).toBe(2);
  });

  it('enforces the account-wide aggregate lot cap across symbols', async () => {
    const { userId, account } = await seedAccount({ maxAggregateLots: 1.5 });

    await placeEurusd(account._id, userId, 1);
    await expect(placeEurusd(account._id, userId, 1)).rejects.toThrow(/total exposure/);
  });

  it('an exact fit at the cap is allowed - float sums must not reject it', async () => {
    const { userId, account } = await seedAccount({ symbolMaxLots: { EURUSD: 0.3 } });

    await placeEurusd(account._id, userId, 0.1);
    await placeEurusd(account._id, userId, 0.1);
    // 0.1+0.1+0.1 === 0.30000000000000004 in floats - epsilon keeps it legal.
    const third = await placeEurusd(account._id, userId, 0.1);
    expect(third.status).toBe('open');
  });

  it('accounts without the new caps keep the historical behavior', async () => {
    const { userId, account } = await seedAccount();

    await placeEurusd(account._id, userId, 1);
    await placeEurusd(account._id, userId, 1);
    const third = await placeEurusd(account._id, userId, 1);
    expect(third.status).toBe('open');
  });
});

describe('Trailing drawdown mode', () => {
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

  it('breaches when equity falls below the high-water-mark floor that a static account would survive', async () => {
    // HWM 120k, 6% of initial (6k) allowed -> trailing floor 114k. Equity
    // 113k is fine statically (floor 94k) but breaches trailing.
    const { account } = await seedAccount(
      { drawdownMode: 'trailing' },
      { equity: 113_000, balance: 113_000, highestEquity: 120_000, dayStartEquity: 113_500 },
    );

    const result = await RuleEngineService.evaluateAccount(String(account._id));
    expect(result.status).toBe('breached');
    expect(result.breachReason).toBe('total_loss_breach');
  });

  it('static accounts with the same numbers do not breach - historical behavior preserved', async () => {
    const { account } = await seedAccount(
      {},
      { equity: 113_000, balance: 113_000, highestEquity: 120_000, dayStartEquity: 113_500 },
    );

    const result = await RuleEngineService.evaluateAccount(String(account._id));
    expect(result.status).toBe('active');
  });
});
