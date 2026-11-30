import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { LedgerEntry } from '../../src/models/LedgerEntry';
import { User } from '../../src/models/User';
import { LedgerService } from '../../src/modules/ledger/ledger.service';
import { AccountsService } from '../../src/modules/accounts/accounts.service';
import { ExecutionService } from '../../src/modules/trading/execution.service';
import { closePositionAtomic } from '../../src/modules/trading/closePositionCore';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { FraudEngineService } from '../../src/modules/fraud-engine/fraudEngine.service';
import { runReconciliationSweep } from '../../src/jobs/reconciliation.job';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { dayKeyFromDate } from '../../src/modules/rule-engine/tradingDays.rules';
import type { AuthPayload } from '../../src/common/types/express';

function fakeQuote(bid: number, ask: number) {
  return { symbol: '', bid, ask, timestamp: Date.now() };
}

async function seedAccount(overrides: Record<string, unknown> = {}) {
  const user = await User.create({
    fullName: 'Ledger Trader',
    email: `ledger-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
  });
  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: `FN-LEDGER-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `ledger-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: { ...buildRuleSet('standard', 'two_step'), lotSizeConsistency: false },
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
  return { user, account };
}

describe('LedgerEntry immutability', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });

  it('refuses updates and deletes - correction is only expressible as a reversal', async () => {
    const { account } = await seedAccount();
    const entry = await LedgerService.record({
      tradingAccountId: account._id,
      type: 'ADMIN_ADJUSTMENT',
      amount: 100,
      balanceAfter: 10100,
      description: 'goodwill',
    });
    expect(entry).not.toBeNull();

    await expect(LedgerEntry.updateOne({ _id: entry!._id }, { $set: { amount: 999 } })).rejects.toThrow(/append-only/);
    await expect(LedgerEntry.deleteOne({ _id: entry!._id })).rejects.toThrow(/append-only/);
    await expect(LedgerEntry.findOneAndUpdate({ _id: entry!._id }, { $set: { amount: 1 } })).rejects.toThrow(/append-only/);

    const untouched = await LedgerEntry.findById(entry!._id);
    expect(untouched!.amount).toBe(100);
  });

  it('reversal appends an inverse entry that nets the original to zero', async () => {
    const { account } = await seedAccount();
    const entry = await LedgerService.record({
      tradingAccountId: account._id,
      type: 'ADMIN_ADJUSTMENT',
      amount: 250,
      balanceAfter: 10250,
      description: 'mistaken credit',
    });

    await LedgerService.reverse(String(entry!._id), 'Applied to the wrong account', String(new Types.ObjectId()));

    const derived = await LedgerService.derivedBalance(account._id);
    expect(derived).toBe(0); // 250 + (-250), no opening entry in this fixture

    const reversal = await LedgerEntry.findOne({ type: 'REVERSAL' });
    expect(reversal!.amount).toBe(-250);
    expect(String(reversal!.reversalOf)).toBe(String(entry!._id));
  });
});

describe('Ledger records every balance movement', () => {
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

  it('an admin adjustment is recorded and derives the new balance', async () => {
    const { account } = await seedAccount();
    await LedgerService.ensureInception(account._id);

    await AccountsService.adjustBalance(String(account._id), 500, 'Goodwill for the outage', String(new Types.ObjectId()));

    const derived = await LedgerService.derivedBalance(account._id);
    const persisted = await TradingAccount.findById(account._id);
    expect(derived).toBe(persisted!.balance);
    expect(derived).toBe(10500);
  });

  it('a full trade round trip derives exactly the stored balance', async () => {
    const { user, account } = await seedAccount();
    await LedgerService.ensureInception(account._id);
    const auth: AuthPayload = { sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 };

    const position = await ExecutionService.placeOrder(
      { tradingAccountId: String(account._id), symbol: 'EURUSD', side: 'buy', orderType: 'market', lotSize: 0.1 },
      { ip: '127.0.0.1', deviceFingerprint: 'test' },
      auth,
    );
    // Close at a higher bid so the trade books a profit.
    vi.spyOn(marketDataService, 'getFreshQuote').mockReturnValue(fakeQuote(1.145, 1.1452));
    await closePositionAtomic(String(position._id), 'manual');

    const persisted = await TradingAccount.findById(account._id);
    const derived = await LedgerService.derivedBalance(account._id);
    expect(derived).toBeCloseTo(persisted!.balance, 2);

    const types = (await LedgerEntry.find({ tradingAccountId: account._id })).map((e) => e.type);
    expect(types).toContain('TRADE_REALIZED_PNL');
  });

  it('inception is idempotent and never moves the balance', async () => {
    const { account } = await seedAccount();

    expect(await LedgerService.ensureInception(account._id)).toBe(true);
    expect(await LedgerService.ensureInception(account._id)).toBe(false);

    expect(await LedgerEntry.countDocuments({ tradingAccountId: account._id })).toBe(1);
    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.balance).toBe(10000);
    expect(await LedgerService.derivedBalance(account._id)).toBe(10000);
  });
});

describe('Reconciliation ledger invariant', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });

  it('opens a ledger for an account that has none instead of flagging it', async () => {
    const { account } = await seedAccount();

    const found = await runReconciliationSweep();

    expect(found.some((d) => d.check === 'ledger_vs_balance')).toBe(false);
    expect(await LedgerEntry.countDocuments({ tradingAccountId: account._id, type: 'LEDGER_INCEPTION' })).toBe(1);
  });

  it('flags a balance movement that bypassed the ledger', async () => {
    const { account } = await seedAccount();
    await LedgerService.ensureInception(account._id);

    // Simulate a rogue write that skipped the ledger entirely.
    await TradingAccount.updateOne({ _id: account._id }, { $inc: { balance: 750, equity: 750 } });

    const found = await runReconciliationSweep();

    const hit = found.find((d) => d.check === 'ledger_vs_balance');
    expect(hit).toBeDefined();
    expect(hit!.detail.storedBalance).toBe(10750);
    expect(hit!.detail.derivedBalance).toBe(10000);
  });
});
