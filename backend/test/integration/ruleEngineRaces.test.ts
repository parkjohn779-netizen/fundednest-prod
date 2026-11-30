import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { RuleViolation } from '../../src/models/RuleViolation';
import { Notification } from '../../src/models/Notification';
import { User } from '../../src/models/User';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { RuleEngineService } from '../../src/modules/rule-engine/ruleEngine.service';

async function seedUser() {
  return User.create({ fullName: 'Race Trader', email: `race-${Date.now()}@example.com`, passwordHash: 'hash', role: 'trader', isEmailVerified: true });
}

async function seedAccount(overrides: Record<string, unknown> = {}) {
  const user = await seedUser();
  return TradingAccount.create({
    userId: user._id,
    accountNumber: `FN-RACE-${Date.now()}`,
    tradingLogin: `race-login-${Date.now()}`,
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
    ...overrides,
  });
}

describe('RuleEngineService concurrency guards', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('a concurrent double-evaluation of a breaching account produces exactly one breach (one violation, one set of side effects)', async () => {
    // Equity 9,000 against a 10,000 day-start with a 5% daily-loss limit:
    // clearly breached, so every evaluation that reads status==='active'
    // will try to breach. The CAS must let exactly one win.
    const account = await seedAccount({ equity: 9000 });

    await Promise.all([
      RuleEngineService.evaluateAccount(String(account._id)),
      RuleEngineService.evaluateAccount(String(account._id)),
      RuleEngineService.evaluateAccount(String(account._id)),
    ]);

    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.status).toBe('breached');
    expect(persisted!.breachReason).toBe('daily_loss_breach');

    const violations = await RuleViolation.countDocuments({ tradingAccountId: account._id });
    expect(violations).toBe(1);

    const breachNotifications = await Notification.countDocuments({ userId: account.userId, category: 'account_breached' });
    expect(breachNotifications).toBe(1);
  });

  it('a concurrent double-evaluation of a target-met one_step account funds it exactly once', async () => {
    const account = await seedAccount({
      challengeType: 'one_step',
      accountKind: 'one_step',
      // minTradingDays 0 so the advance path is reachable without seeding
      // days of trades - this test is about the CAS, not the day counting.
      ruleSet: buildRuleSet('standard', 'one_step', { minTradingDays: 0 }),
      balance: 11100,
      equity: 11100,
    });

    await Promise.all([
      RuleEngineService.evaluateAccount(String(account._id)),
      RuleEngineService.evaluateAccount(String(account._id)),
      RuleEngineService.evaluateAccount(String(account._id)),
    ]);

    // Fresh-account lifecycle: the CAS is the active->passed claim - the
    // race must mint EXACTLY ONE funded successor, never two.
    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.status).toBe('passed');
    const successors = await TradingAccount.find({ previousAccountId: account._id });
    expect(successors).toHaveLength(1);
    expect(successors[0].phase).toBe('funded');
    expect(successors[0].payoutEligible).toBe(true);

    const fundedNotifications = await Notification.countDocuments({ userId: account.userId, category: 'account_funded' });
    expect(fundedNotifications).toBe(1);
  });

  it('a concurrent double-evaluation of a target-met two_step phase_1 account advances it exactly once', async () => {
    const account = await seedAccount({
      ruleSet: buildRuleSet('standard', 'two_step', { minTradingDays: 0 }),
      balance: 10900, // 8% phase-1 target on 10,000 is 10,800
      equity: 10900,
    });

    await Promise.all([
      RuleEngineService.evaluateAccount(String(account._id)),
      RuleEngineService.evaluateAccount(String(account._id)),
    ]);

    // Exactly one phase_2 successor despite the concurrent evaluations.
    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.status).toBe('passed');
    const successors = await TradingAccount.find({ previousAccountId: account._id });
    expect(successors).toHaveLength(1);
    expect(successors[0].phase).toBe('phase_2');
    expect(successors[0].tradingDaysCount).toBe(0);
    expect(successors[0].balance).toBe(successors[0].accountSize);

    const passedNotifications = await Notification.countDocuments({ userId: account.userId, category: 'account_passed' });
    expect(passedNotifications).toBe(1);
  });
});
