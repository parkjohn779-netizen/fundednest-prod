import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { AuditLog } from '../../src/models/AuditLog';
import { Notification } from '../../src/models/Notification';
import { AccountsService } from '../../src/modules/accounts/accounts.service';
import { runReconciliationSweep } from '../../src/jobs/reconciliation.job';
import { Trade } from '../../src/models/Trade';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { dayKeyFromDate } from '../../src/modules/rule-engine/tradingDays.rules';

async function seedAccount() {
  const userId = new Types.ObjectId();
  return TradingAccount.create({
    userId,
    accountNumber: `FN-ADJ-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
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
  });
}

describe('AccountsService.adjustBalance', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('applies a credit atomically to balance AND equity, audits before/after, and notifies the trader', async () => {
    const account = await seedAccount();
    const adminId = String(new Types.ObjectId());

    const updated = await AccountsService.adjustBalance(String(account._id), 250, 'Goodwill correction for outage slippage', adminId);

    expect(updated.balance).toBe(10250);
    expect(updated.equity).toBe(10250);

    const audit = await AuditLog.findOne({ action: 'accounts.admin_adjustment', targetId: String(account._id) });
    expect(audit).not.toBeNull();
    expect(audit!.metadata).toMatchObject({ amount: 250, balanceBefore: 10000, balanceAfter: 10250, reason: 'Goodwill correction for outage slippage' });

    const note = await Notification.findOne({ userId: account.userId, category: 'account_adjustment' });
    expect(note).not.toBeNull();
    expect(note!.message).toContain('credit');
    expect(note!.message).toContain('Goodwill correction');
  });

  it('debits with a negative amount', async () => {
    const account = await seedAccount();
    const updated = await AccountsService.adjustBalance(String(account._id), -100, 'Duplicate credit reversal', String(new Types.ObjectId()));
    expect(updated.balance).toBe(9900);
  });

  it('the reconciliation sweep treats an audited adjustment as explained drift, not a warning', async () => {
    const account = await seedAccount();
    // A trade recorded balanceAfter 10100...
    await Trade.create({
      tradingAccountId: account._id,
      userId: account.userId,
      positionId: new Types.ObjectId(),
      symbol: 'EURUSD',
      side: 'buy',
      action: 'close',
      lotSize: 0.1,
      price: 1.14,
      pnl: 100,
      balanceAfter: 10100,
      equityAfter: 10100,
    });
    await TradingAccount.updateOne({ _id: account._id }, { $set: { balance: 10100, equity: 10100 } });
    // ...then an audited adjustment moves balance beyond it.
    await AccountsService.adjustBalance(String(account._id), 400, 'Documented correction', String(new Types.ObjectId()));

    const found = await runReconciliationSweep();
    expect(found.some((d) => d.accountId === String(account._id) && d.check === 'balance_vs_last_trade')).toBe(false);
  });
});
