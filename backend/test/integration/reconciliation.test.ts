import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Trade } from '../../src/models/Trade';
import { AuditLog } from '../../src/models/AuditLog';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { runReconciliationSweep } from '../../src/jobs/reconciliation.job';
import { dayKeyFromDate } from '../../src/modules/rule-engine/tradingDays.rules';

async function seedAccount(overrides: Record<string, unknown> = {}) {
  const userId = new Types.ObjectId();
  return TradingAccount.create({
    userId,
    accountNumber: `FN-RECON-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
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
    dayStartDate: dayKeyFromDate(new Date()),
    phaseStartBalance: 10000,
    phase: 'phase_1',
    status: 'active',
    ...overrides,
  });
}

describe('runReconciliationSweep', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('a consistent account produces no discrepancies', async () => {
    await seedAccount();
    const found = await runReconciliationSweep();
    expect(found).toHaveLength(0);
  });

  it('flags equity drifting from balance on a flat book and writes an audit entry', async () => {
    const account = await seedAccount({ equity: 10_250, balance: 10_000 });

    const found = await runReconciliationSweep();

    expect(found.some((d) => d.check === 'equity_vs_balance_flat_book' && d.accountId === String(account._id))).toBe(true);
    const audit = await AuditLog.findOne({ action: 'reconciliation.warning', targetId: String(account._id) });
    expect(audit).not.toBeNull();
  });

  it('flags a high-water mark below current equity', async () => {
    await seedAccount({ equity: 10_500, balance: 10_500, highestEquity: 10_000 });

    const found = await runReconciliationSweep();
    expect(found.some((d) => d.check === 'highest_equity_below_equity')).toBe(true);
  });

  it('flags a stale daily baseline', async () => {
    await seedAccount({ dayStartDate: '2026-01-01' });

    const found = await runReconciliationSweep();
    expect(found.some((d) => d.check === 'daily_baseline_not_rolled_over')).toBe(true);
  });

  it('flags balance drifting from the last trade with no admin action in between - but skips when one exists', async () => {
    const drifted = await seedAccount({ balance: 10_500, equity: 10_500 });
    await Trade.create({
      tradingAccountId: drifted._id,
      userId: drifted.userId,
      positionId: new Types.ObjectId(),
      symbol: 'EURUSD',
      side: 'buy',
      action: 'close',
      lotSize: 0.1,
      price: 1.14,
      pnl: 100,
      balanceAfter: 10_100,
      equityAfter: 10_100,
    });

    const adjusted = await seedAccount({ balance: 10_500, equity: 10_500 });
    await Trade.create({
      tradingAccountId: adjusted._id,
      userId: adjusted.userId,
      positionId: new Types.ObjectId(),
      symbol: 'EURUSD',
      side: 'buy',
      action: 'close',
      lotSize: 0.1,
      price: 1.14,
      pnl: 100,
      balanceAfter: 10_100,
      equityAfter: 10_100,
    });
    // A later audited admin action legitimately explains the drift.
    // createdAt is set explicitly rather than left to the default: the job
    // matches on `createdAt > lastTrade.createdAt`, and seeding both rows
    // back-to-back can land them in the SAME millisecond, in which case the
    // strict comparison silently fails and the admin action looks absent.
    const trade = await Trade.findOne({ tradingAccountId: adjusted._id }).sort({ createdAt: -1 });
    await AuditLog.create({
      action: 'accounts.size_changed',
      targetType: 'TradingAccount',
      targetId: String(adjusted._id),
      createdAt: new Date(trade!.createdAt.getTime() + 1_000),
    });

    const found = await runReconciliationSweep();

    expect(found.some((d) => d.check === 'balance_vs_last_trade' && d.accountId === String(drifted._id))).toBe(true);
    expect(found.some((d) => d.check === 'balance_vs_last_trade' && d.accountId === String(adjusted._id))).toBe(false);
  });
});
