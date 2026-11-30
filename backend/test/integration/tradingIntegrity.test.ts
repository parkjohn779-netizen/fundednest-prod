import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { ExecutionService } from '../../src/modules/trading/execution.service';
import { RuleEngineService } from '../../src/modules/rule-engine/ruleEngine.service';
import { closePositionAtomic } from '../../src/modules/trading/closePositionCore';
import { computeDailySwap } from '../../src/modules/trading/swap.util';
import { assertExitNotTightenedDuringHold } from '../../src/modules/trading/positionExitPolicy';
import { getSymbolSpec } from '../../src/modules/market-data/symbols';
import { retryBreachedAccountCloses, runReconciliationSweep } from '../../src/jobs/reconciliation.job';

const MONDAY_NOON = new Date('2026-11-02T12:00:00.000Z');
const SATURDAY_NOON = new Date('2026-11-07T12:00:00.000Z');
let seq = 0;

const quote = (symbol: string, bid: number, timestamp = Date.now()) => ({ symbol, bid, ask: bid, timestamp });

async function seedAccount(overrides: Record<string, unknown> = {}) {
  seq += 1;
  return TradingAccount.create({
    userId: new Types.ObjectId(),
    accountNumber: `TI-${seq}`,
    tradingLogin: `ti-${seq}`,
    tradingPasswordHash: 'x',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: buildRuleSet('standard', 'two_step'),
    accountSize: 100000,
    initialBalance: 100000,
    balance: 100000,
    equity: 100000,
    highestEquity: 100000,
    dayStartEquity: 100000,
    dayStartDate: '2026-11-02',
    phaseStartBalance: 100000,
    phaseStartedAt: new Date(),
    phase: 'phase_1',
    status: 'active',
    profitSplit: 80,
    ...overrides,
  });
}

async function seedPosition(accountId: unknown, symbol: string, side: 'buy' | 'sell', openPrice: number, lotSize = 1) {
  return Position.create({ tradingAccountId: accountId, userId: new Types.ObjectId(), symbol, side, orderType: 'market', status: 'open', lotSize, openPrice, openedAt: new Date() });
}

/** BTC is live, EURUSD's last price is real but stale. */
function mockQuotes(staleEurusd: number, liveBtc: number) {
  vi.spyOn(marketDataService, 'getFreshQuote').mockImplementation((symbol: string) => (symbol === 'BTCUSD' ? quote('BTCUSD', liveBtc) : undefined));
  vi.spyOn(marketDataService, 'getQuote').mockImplementation((symbol: string) => {
    if (symbol === 'BTCUSD') return quote('BTCUSD', liveBtc);
    return symbol === 'EURUSD' ? quote('EURUSD', staleEurusd, Date.now() - 60_000) : undefined;
  });
}

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('equity with a stale leg', () => {
  it('does not breach on a loser when a stale winner would offset it', async () => {
    vi.useFakeTimers({ now: MONDAY_NOON, toFake: ['Date'] });
    const account = await seedAccount();
    await seedPosition(account._id, 'EURUSD', 'buy', 1.0, 1); // +$10,000 at the stale 1.10
    await seedPosition(account._id, 'BTCUSD', 'buy', 100000, 1); // -$9,000 at 91,000
    mockQuotes(1.1, 91000);

    await ExecutionService.recomputeEquity((await TradingAccount.findById(account._id))!);
    await RuleEngineService.evaluateAccount(String(account._id));

    const stored = await TradingAccount.findById(account._id);
    expect(stored?.equity).toBeCloseTo(101000);
    expect(stored?.equityFullyPriced).toBe(false);
    expect(stored?.status).toBe('active');
  });

  it('defers the breach decision while a leg is unpriced, then decides once it is', async () => {
    vi.useFakeTimers({ now: MONDAY_NOON, toFake: ['Date'] });
    const account = await seedAccount();
    await seedPosition(account._id, 'EURUSD', 'buy', 1.1, 1);
    await seedPosition(account._id, 'BTCUSD', 'buy', 100000, 1);
    mockQuotes(1.1, 80000); // a real $20,000 loss

    await ExecutionService.recomputeEquity((await TradingAccount.findById(account._id))!);
    await RuleEngineService.evaluateAccount(String(account._id));
    expect((await TradingAccount.findById(account._id))?.status).toBe('active');

    vi.spyOn(marketDataService, 'getFreshQuote').mockImplementation((symbol: string) =>
      symbol === 'BTCUSD' ? quote('BTCUSD', 80000) : quote('EURUSD', 1.1),
    );
    await ExecutionService.recomputeEquity((await TradingAccount.findById(account._id))!);
    await RuleEngineService.evaluateAccount(String(account._id));
    expect((await TradingAccount.findById(account._id))?.status).toBe('breached');
  });

  it('treats a closed market\'s last price as the real mark, so weekend crypto losses still breach', async () => {
    vi.useFakeTimers({ now: SATURDAY_NOON, toFake: ['Date'] });
    const account = await seedAccount();
    await seedPosition(account._id, 'EURUSD', 'buy', 1.1, 1);
    await seedPosition(account._id, 'BTCUSD', 'buy', 100000, 1);
    mockQuotes(1.1, 80000);

    await ExecutionService.recomputeEquity((await TradingAccount.findById(account._id))!);
    const stored = await TradingAccount.findById(account._id);
    expect(stored?.equityFullyPriced).toBe(true);

    await RuleEngineService.evaluateAccount(String(account._id));
    expect((await TradingAccount.findById(account._id))?.status).toBe('breached');
  });
});

describe('breach clean-up', () => {
  it('cancels pending orders when an account breaches', async () => {
    vi.useFakeTimers({ now: MONDAY_NOON, toFake: ['Date'] });
    const account = await seedAccount({ equity: 80000 });
    const pending = await Position.create({ tradingAccountId: account._id, userId: new Types.ObjectId(), symbol: 'EURUSD', side: 'buy', orderType: 'limit', status: 'pending', lotSize: 1, requestedPrice: 1 });

    await RuleEngineService.evaluateAccount(String(account._id));

    expect((await Position.findById(pending._id))?.status).toBe('cancelled');
  });

  it('retries closing positions the breach could not close at the time', async () => {
    vi.useFakeTimers({ now: MONDAY_NOON, toFake: ['Date'] });
    const account = await seedAccount({ status: 'breached' });
    const stranded = await seedPosition(account._id, 'BTCUSD', 'buy', 100000, 0.01);
    vi.spyOn(marketDataService, 'getFreshQuote').mockReturnValue(quote('BTCUSD', 100000));

    await retryBreachedAccountCloses();

    expect((await Position.findById(stranded._id))?.status).toBe('closed');
  });
});

describe('settlement', () => {
  it('clears the marker after a normal close', async () => {
    vi.useFakeTimers({ now: MONDAY_NOON, toFake: ['Date'] });
    const account = await seedAccount();
    const position = await seedPosition(account._id, 'BTCUSD', 'buy', 100000, 0.01);
    vi.spyOn(marketDataService, 'getFreshQuote').mockReturnValue(quote('BTCUSD', 101000));

    await closePositionAtomic(String(position._id), 'manual');

    const stored = await Position.findById(position._id);
    expect(stored?.status).toBe('closed');
    expect(stored?.settlementPending).toBeUndefined();
  });

  it('reports a close that never credited the balance, which the ledger cannot see', async () => {
    const account = await seedAccount({ dayStartDate: new Date().toISOString().slice(0, 10) });
    const position = await seedPosition(account._id, 'EURUSD', 'buy', 1.1);
    await Position.collection.updateOne(
      { _id: position._id },
      { $set: { status: 'closed', pnl: 500, settlementPending: true, updatedAt: new Date(Date.now() - 10 * 60 * 1000) } },
    );

    const found = await runReconciliationSweep();

    expect(found.some((d) => d.check === 'position_settlement_incomplete')).toBe(true);
  });

  it('reports a passed account that never got its successor', async () => {
    await seedAccount({ status: 'passed', passedAt: new Date(Date.now() - 10 * 60 * 1000) });
    const found = await runReconciliationSweep();
    expect(found.some((d) => d.check === 'passed_without_successor')).toBe(true);
  });
});

describe('minimum holding period', () => {
  const ruleSet = { minimumHoldingSeconds: 120 };
  const fresh = { side: 'buy' as const, openedAt: new Date(), openPrice: 1.1 };
  const PIP = 0.0001;

  it('blocks a take profit placed next to the entry', () => {
    expect(() => assertExitNotTightenedDuringHold(fresh, ruleSet, { takeProfit: 1.10001 }, PIP)).toThrow(/holding period/);
  });

  it('blocks a stop that locks in profit, and a very tight trailing stop', () => {
    expect(() => assertExitNotTightenedDuringHold(fresh, ruleSet, { stopLoss: 1.1001 }, PIP)).toThrow(/holding period/);
    expect(() => assertExitNotTightenedDuringHold(fresh, ruleSet, { trailingStopPips: 1 }, PIP)).toThrow(/holding period/);
  });

  it('still allows a normal target, a normal trail, and reducing risk', () => {
    expect(() => assertExitNotTightenedDuringHold(fresh, ruleSet, { takeProfit: 1.12 }, PIP)).not.toThrow();
    expect(() => assertExitNotTightenedDuringHold(fresh, ruleSet, { trailingStopPips: 30 }, PIP)).not.toThrow();
    expect(() => assertExitNotTightenedDuringHold(fresh, ruleSet, { stopLoss: 1.09 }, PIP)).not.toThrow();
  });

  it('allows anything after the window, and on accounts without the rule', () => {
    const old = { ...fresh, openedAt: new Date(Date.now() - 200_000) };
    expect(() => assertExitNotTightenedDuringHold(old, ruleSet, { takeProfit: 1.10001 }, PIP)).not.toThrow();
    expect(() => assertExitNotTightenedDuringHold(fresh, {}, { takeProfit: 1.10001 }, PIP)).not.toThrow();
  });
});

describe('swap', () => {
  it('charges seven days across a week for forex', () => {
    const spec = getSymbolSpec('EURUSD');
    const oneDay = Math.abs(computeDailySwap(spec, 1.1, 1, new Date('2026-11-02T00:00:00Z')));
    const week = Array.from({ length: 7 }, (_, i) => computeDailySwap(spec, 1.1, 1, new Date(Date.UTC(2026, 10, 2 + i))));
    expect(Math.abs(week.reduce((sum, day) => sum + day, 0))).toBeCloseTo(oneDay * 7);
  });
});
