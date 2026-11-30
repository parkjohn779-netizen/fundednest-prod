import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { Trade } from '../../src/models/Trade';
import { User } from '../../src/models/User';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { RuleEngineService } from '../../src/modules/rule-engine/ruleEngine.service';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { closeBeforeWeekend } from '../../src/jobs/weekendClose.job';

const FRIDAY_2045 = new Date('2026-11-06T20:45:00.000Z');
const MONDAY_NOON = new Date('2026-11-02T12:00:00.000Z');
let seq = 0;

async function seedUser() {
  seq += 1;
  return User.create({ fullName: 'Rules Test', email: `rules${seq}@example.com`, passwordHash: 'x', role: 'trader', isEmailVerified: true, kycStatus: 'approved' });
}

async function seedAccount(overrides: Record<string, unknown> = {}) {
  seq += 1;
  const user = await seedUser();
  return TradingAccount.create({
    userId: user._id, accountNumber: `PR-${seq}`, tradingLogin: `pr-${seq}`, tradingPasswordHash: 'x', accountKind: 'two_step', challengeType: 'two_step',
    ruleSetKey: 'standard', ruleSet: { ...buildRuleSet('standard', 'two_step'), minTradingDays: 0 }, accountSize: 100000, initialBalance: 100000,
    balance: 100000, equity: 100000, highestEquity: 100000, dayStartEquity: 100000, dayStartDate: '2026-11-02', phaseStartBalance: 100000,
    phaseStartedAt: new Date(Date.now() - 30 * 86_400_000), phase: 'phase_1', status: 'active', profitSplit: 80,
    ...overrides,
  });
}

const position = (accountId: unknown, symbol: string) =>
  Position.create({ tradingAccountId: accountId, userId: new Types.ObjectId(), symbol, side: 'buy', orderType: 'market', status: 'open', lotSize: 0.01, openPrice: 1, openedAt: new Date(Date.now() - 3_600_000) });

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('weekend auto-close', () => {
  it('closes forex and metals on restricted accounts, and leaves crypto and permitted accounts alone', async () => {
    vi.useFakeTimers({ now: FRIDAY_2045, toFake: ['Date'] });
    vi.spyOn(marketDataService, 'getFreshQuote').mockImplementation((symbol: string) => ({ symbol, bid: 1, ask: 1, timestamp: Date.now() }));
    const restricted = await seedAccount();
    const permitted = await seedAccount({ ruleSet: { ...buildRuleSet('standard', 'two_step'), weekendHoldingAllowed: true } });
    const fx = await position(restricted._id, 'EURUSD');
    const crypto = await position(restricted._id, 'BTCUSD');
    const allowedFx = await position(permitted._id, 'EURUSD');

    expect(await closeBeforeWeekend()).toBe(1);

    const fxAfter = await Position.findById(fx._id);
    expect(fxAfter?.status).toBe('closed');
    expect(fxAfter?.closeReason).toBe('weekend_close');
    expect((await Position.findById(crypto._id))?.status).toBe('open');
    expect((await Position.findById(allowedFx._id))?.status).toBe('open');
  });
});

describe('Loss Protection', () => {
  it('restarts an evaluation phase instead of breaching, once', async () => {
    vi.useFakeTimers({ now: MONDAY_NOON, toFake: ['Date'] });
    const account = await seedAccount({ lossProtection: true, equity: 96000, balance: 96000 });

    await RuleEngineService.evaluateAccount(String(account._id));
    const saved = await TradingAccount.findById(account._id);
    expect(saved?.status).toBe('active');
    expect(saved?.balance).toBe(100000);
    expect(saved?.lossProtectionUsedAt).toBeInstanceOf(Date);

    await TradingAccount.updateOne({ _id: account._id }, { equity: 96000, balance: 96000 });
    await RuleEngineService.evaluateAccount(String(account._id));
    expect((await TradingAccount.findById(account._id))?.status).toBe('breached');
  });

  it('does not apply to funded accounts', async () => {
    vi.useFakeTimers({ now: MONDAY_NOON, toFake: ['Date'] });
    const account = await seedAccount({ lossProtection: true, phase: 'funded', equity: 96000, balance: 96000 });
    await RuleEngineService.evaluateAccount(String(account._id));
    expect((await TradingAccount.findById(account._id))?.status).toBe('breached');
  });

  it('is only sold for active evaluation accounts without it', async () => {
    const funded = await seedAccount({ phase: 'funded' });
    await expect(
      PaymentsService.createCheckout({ userId: String(funded.userId), purpose: 'loss_protection', tradingAccountId: String(funded._id) }),
    ).rejects.toThrow(/active evaluation/);
  });
});

describe('payout rules on new accounts', () => {
  const auth = (a: { userId: unknown }) => ({ sub: String(a.userId), role: 'trader' as const, email: 'x@example.com', tokenVersion: 0 });
  const funded = (overrides: Record<string, unknown> = {}) =>
    seedAccount({ phase: 'funded', payoutEligible: true, balance: 110000, equity: 110000, ...overrides });
  const closeTrade = (accountId: unknown, pnl: number, daysAgo: number) =>
    Trade.create({ tradingAccountId: accountId, userId: new Types.ObjectId(), positionId: new Types.ObjectId(), symbol: 'EURUSD', side: 'buy', action: 'close', lotSize: 1, price: 1, pnl, balanceAfter: 1, equityAfter: 1, createdAt: new Date(Date.now() - daysAgo * 86_400_000) });

  it('enforces the $50 minimum', async () => {
    const account = await funded();
    await expect(PayoutService.requestPayout(String(account._id), 40, 'bank_transfer', 'ACC-1234', auth(account))).rejects.toThrow(/minimum payout is \$50/);
  });

  it('enforces 14 days between payouts', async () => {
    const account = await funded({ lastPayoutAt: new Date(Date.now() - 3 * 86_400_000) });
    await expect(PayoutService.requestPayout(String(account._id), 100, 'bank_transfer', 'ACC-1234', auth(account))).rejects.toThrow(/14 days apart/);
  });

  it('refuses when one day dominates the profit', async () => {
    const account = await funded();
    for (let d = 1; d <= 10; d++) await closeTrade(account._id, d === 1 ? 9000 : 100, d);
    await expect(PayoutService.requestPayout(String(account._id), 100, 'bank_transfer', 'ACC-1234', auth(account))).rejects.toThrow(/best day/);
  });

  it('allows consistent profit', async () => {
    const account = await funded();
    for (let d = 1; d <= 12; d++) await closeTrade(account._id, 800, d);
    await expect(PayoutService.requestPayout(String(account._id), 100, 'bank_transfer', 'ACC-1234', auth(account))).resolves.toBeTruthy();
  });

  it('never applies to accounts bought before the rules existed', async () => {
    const legacyRules = { ...buildRuleSet('standard', 'two_step'), minTradingDays: 0, payoutMinAmount: undefined, payoutIntervalDays: undefined, payoutConsistencyPercent: undefined };
    const account = await funded({ ruleSet: legacyRules, lastPayoutAt: new Date(Date.now() - 86_400_000) });
    await closeTrade(account._id, 9000, 1);
    await expect(PayoutService.requestPayout(String(account._id), 20, 'bank_transfer', 'ACC-1234', auth(account))).resolves.toBeTruthy();
  });
});
