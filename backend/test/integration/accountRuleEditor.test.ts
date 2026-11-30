import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { AccountRuleOverride } from '../../src/models/AccountRuleOverride';
import { AuditLog } from '../../src/models/AuditLog';
import { Notification } from '../../src/models/Notification';
import { User } from '../../src/models/User';
import { AccountsService } from '../../src/modules/accounts/accounts.service';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';

const ADMIN_ID = String(new Types.ObjectId());

async function seedAccount(ruleSetOverrides: Record<string, unknown> = {}) {
  const user = await User.create({
    fullName: 'Rule Trader',
    email: `rules-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
  });
  return TradingAccount.create({
    userId: user._id,
    accountNumber: `FN-RULES-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `rules-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: { ...buildRuleSet('standard', 'two_step'), ...ruleSetOverrides },
    accountSize: 10000,
    initialBalance: 10000,
    balance: 10000,
    equity: 10000,
    leverage: 100,
    profitSplit: 80,
    highestEquity: 10000,
    dayStartEquity: 10000,
    dayStartDate: new Date().toISOString().slice(0, 10),
    phaseStartBalance: 10000,
    phase: 'phase_1',
    status: 'active',
  });
}

describe('AccountsService.updateAccountRules', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('applies a rule change, records an immutable override, audits it, and notifies the trader', async () => {
    const account = await seedAccount();
    const originalMaxLot = account.ruleSet.maxLotSize;

    const { applied } = await AccountsService.updateAccountRules(
      String(account._id),
      { maxLotSize: 2.5 },
      'Reduced after risk review',
      ADMIN_ID,
    );

    expect(applied).toEqual([{ rule: 'maxLotSize', oldValue: originalMaxLot, newValue: 2.5 }]);

    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.ruleSet.maxLotSize).toBe(2.5);

    const override = await AccountRuleOverride.findOne({ tradingAccountId: account._id, rule: 'maxLotSize' });
    expect(override!.oldValue).toBe(originalMaxLot);
    expect(override!.newValue).toBe(2.5);
    expect(override!.reason).toBe('Reduced after risk review');

    expect(await AuditLog.countDocuments({ action: 'accounts.rules_updated', targetId: String(account._id) })).toBe(1);
    expect(await Notification.countDocuments({ userId: account.userId, category: 'account_adjustment' })).toBe(1);
  });

  it('leaves every untouched field alone - including legacy-absent ones whose absence is their meaning', async () => {
    // minimumHoldingSeconds absent = a pre-rule account that must stay exempt.
    const account = await seedAccount({ minimumHoldingSeconds: undefined, hedgingAllowed: undefined });

    await AccountsService.updateAccountRules(String(account._id), { dailyLossPercent: 4 }, 'Tier adjustment', ADMIN_ID);

    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.ruleSet.dailyLossPercent).toBe(4);
    expect(persisted!.ruleSet.minimumHoldingSeconds).toBeUndefined();
    expect(persisted!.ruleSet.hedgingAllowed).toBeUndefined();
    expect(persisted!.ruleSet.totalLossPercent).toBe(account.ruleSet.totalLossPercent);
  });

  it('edits account-level fields (leverage, profitSplit) through the same audited path', async () => {
    const account = await seedAccount();

    await AccountsService.updateAccountRules(
      String(account._id),
      { leverage: 50, profitSplit: 90 },
      'Scaling reward',
      ADMIN_ID,
    );

    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.leverage).toBe(50);
    expect(persisted!.profitSplit).toBe(90);
    expect(await AccountRuleOverride.countDocuments({ tradingAccountId: account._id })).toBe(2);
  });

  it('is a no-op that records nothing when the submitted value already matches', async () => {
    const account = await seedAccount();

    const { applied } = await AccountsService.updateAccountRules(
      String(account._id),
      { maxLotSize: account.ruleSet.maxLotSize },
      'No actual change',
      ADMIN_ID,
    );

    expect(applied).toHaveLength(0);
    expect(await AccountRuleOverride.countDocuments({ tradingAccountId: account._id })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'accounts.rules_updated' })).toBe(0);
  });

  it('handles map-valued rules (symbolMaxLots) without false no-op detection', async () => {
    const account = await seedAccount();

    const { applied } = await AccountsService.updateAccountRules(
      String(account._id),
      { symbolMaxLots: { XAUUSD: 1, EURUSD: 3 } },
      'Tighter gold cap for this trader',
      ADMIN_ID,
    );

    expect(applied).toHaveLength(1);
    const persisted = await TradingAccount.findById(account._id);
    const caps = persisted!.ruleSet.symbolMaxLots as unknown as Map<string, number>;
    expect(caps.get('XAUUSD')).toBe(1);
    expect(caps.get('EURUSD')).toBe(3);
  });

  it('keeps full override history across successive edits - corrections append, never rewrite', async () => {
    const account = await seedAccount();

    await AccountsService.updateAccountRules(String(account._id), { maxLotSize: 1 }, 'Initial restriction', ADMIN_ID);
    await AccountsService.updateAccountRules(String(account._id), { maxLotSize: 3 }, 'Restriction lifted', ADMIN_ID);

    const history = await AccountRuleOverride.find({ tradingAccountId: account._id, rule: 'maxLotSize' }).sort({ createdAt: 1 });
    expect(history).toHaveLength(2);
    expect(history[0].newValue).toBe(1);
    expect(history[1].oldValue).toBe(1);
    expect(history[1].newValue).toBe(3);
  });
});

describe('AccountsService.getEffectiveRules', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('distinguishes product value, effective value, and explicit override', async () => {
    const account = await seedAccount();
    await AccountsService.updateAccountRules(String(account._id), { maxLotSize: 1.5 }, 'Risk review', ADMIN_ID);

    const view = await AccountsService.getEffectiveRules(String(account._id));

    const maxLot = view.rules.find((r) => r.rule === 'maxLotSize')!;
    expect(maxLot.effectiveValue).toBe(1.5);
    expect(maxLot.overridden).toBe(true);
    expect(maxLot.divergesFromProduct).toBe(true);

    const untouched = view.rules.find((r) => r.rule === 'totalLossPercent')!;
    expect(untouched.overridden).toBe(false);
    expect(untouched.divergesFromProduct).toBe(false);

    expect(view.overrides).toHaveLength(1);
    expect(view.accountLevel.leverage).toBe(100);
  });

  it('flags a legacy account diverging from the current template WITHOUT an override - purchased terms, not an edit', async () => {
    // An account whose snapshot predates a template tightening.
    const account = await seedAccount({ dailyLossPercent: 5 });

    const view = await AccountsService.getEffectiveRules(String(account._id));
    const daily = view.rules.find((r) => r.rule === 'dailyLossPercent')!;

    expect(daily.effectiveValue).toBe(5);
    expect(daily.overridden).toBe(false);
    expect(daily.divergesFromProduct).toBe(true);
  });
});
