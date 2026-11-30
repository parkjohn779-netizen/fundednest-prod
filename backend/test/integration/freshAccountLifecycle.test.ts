import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Position } from '../../src/models/Position';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { RuleEngineService } from '../../src/modules/rule-engine/ruleEngine.service';
import { ExecutionService } from '../../src/modules/trading/execution.service';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { User } from '../../src/models/User';
import type { AuthPayload } from '../../src/common/types/express';

function fakeQuote(bid: number, ask: number) {
  return { symbol: '', bid, ask, timestamp: Date.now() };
}

async function seedUserAndAccount(overrides: Record<string, unknown> = {}) {
  const user = await User.create({
    fullName: 'Lifecycle Trader',
    email: `lifecycle-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
    isEmailVerified: true,
  });
  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: `FN-LIFE-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `life-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: buildRuleSet('standard', 'two_step', { minTradingDays: 0 }),
    accountSize: 10000,
    initialBalance: 10000,
    balance: 10900,
    equity: 10900,
    highestEquity: 10900,
    dayStartEquity: 10900,
    dayStartDate: new Date().toISOString().slice(0, 10),
    phaseStartBalance: 10000,
    phase: 'phase_1',
    status: 'active',
    ...overrides,
  });
  return { user, account };
}

describe('Fresh-account-per-phase lifecycle', () => {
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

  it('carries lineage links across BOTH transitions - origin always points to the purchased account', async () => {
    const { account: origin } = await seedUserAndAccount();

    // Phase 1 pass -> phase 2 successor.
    await RuleEngineService.evaluateAccount(String(origin._id));
    const phase2 = await TradingAccount.findOne({ previousAccountId: origin._id });
    expect(phase2).not.toBeNull();
    expect(String(phase2!.originAccountId)).toBe(String(origin._id));
    expect(phase2!.phase).toBe('phase_2');
    expect(phase2!.balance).toBe(10000); // evaluation profit does NOT carry

    // Put the phase 2 successor at its target and pass it too.
    await TradingAccount.updateOne({ _id: phase2!._id }, { $set: { balance: 10600, equity: 10600, highestEquity: 10600 } });
    await RuleEngineService.evaluateAccount(String(phase2!._id));

    const funded = await TradingAccount.findOne({ previousAccountId: phase2!._id });
    expect(funded).not.toBeNull();
    expect(funded!.phase).toBe('funded');
    // Origin still points at the FIRST account of the lineage, not phase 2.
    expect(String(funded!.originAccountId)).toBe(String(origin._id));
    expect(funded!.balance).toBe(10000);
    expect(funded!.payoutEligible).toBe(true);

    // Old accounts locked with successor links, forming a walkable chain.
    const lockedOrigin = await TradingAccount.findById(origin._id);
    const lockedPhase2 = await TradingAccount.findById(phase2!._id);
    expect(lockedOrigin!.status).toBe('passed');
    expect(lockedPhase2!.status).toBe('passed');
    expect(String(lockedOrigin!.successorAccountId)).toBe(String(phase2!._id));
    expect(String(lockedPhase2!.successorAccountId)).toBe(String(funded!._id));
  });

  it('cancels resting pending orders on the passing account - nothing can fill into a read-only account', async () => {
    const { user, account } = await seedUserAndAccount();
    await Position.create({
      tradingAccountId: account._id,
      userId: user._id,
      symbol: 'EURUSD',
      side: 'buy',
      orderType: 'limit',
      status: 'pending',
      lotSize: 0.1,
      requestedPrice: 1.05,
    });

    await RuleEngineService.evaluateAccount(String(account._id));

    const pending = await Position.findOne({ tradingAccountId: account._id, orderType: 'limit' });
    expect(pending!.status).toBe('cancelled');
  });

  it('a passed account rejects new orders outright', async () => {
    const { user, account } = await seedUserAndAccount();
    await RuleEngineService.evaluateAccount(String(account._id));
    vi.spyOn(marketDataService, 'getFreshQuote').mockReturnValue(fakeQuote(1.14, 1.1402));

    const auth: AuthPayload = { sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 };
    await expect(
      ExecutionService.placeOrder(
        { tradingAccountId: String(account._id), symbol: 'EURUSD', side: 'buy', orderType: 'market', lotSize: 0.1 },
        { ip: '127.0.0.1', deviceFingerprint: 'test' },
        auth,
      ),
    ).rejects.toThrow();

    expect(await Position.countDocuments({ tradingAccountId: account._id, status: 'open' })).toBe(0);
  });

  it('the successor inherits the lineage rule-set snapshot, not today\'s templates', async () => {
    const bespokeRuleSet = { ...buildRuleSet('standard', 'two_step', { minTradingDays: 0 }), maxLotSize: 1.25, minimumHoldingSeconds: 45 };
    const { account } = await seedUserAndAccount({ ruleSet: bespokeRuleSet });

    await RuleEngineService.evaluateAccount(String(account._id));

    const successor = await TradingAccount.findOne({ previousAccountId: account._id });
    expect(successor!.ruleSet.maxLotSize).toBe(1.25);
    expect(successor!.ruleSet.minimumHoldingSeconds).toBe(45);
  });

  it('a new ObjectId-only user id on the account does not break provisioning idempotency on double calls', async () => {
    const { account } = await seedUserAndAccount();

    const [a, b] = await Promise.all([
      RuleEngineService.evaluateAccount(String(account._id)),
      RuleEngineService.evaluateAccount(String(account._id)),
    ]);
    expect(a).toBeDefined();
    expect(b).toBeDefined();

    expect(await TradingAccount.countDocuments({ previousAccountId: account._id })).toBe(1);
    expect(await TradingAccount.countDocuments({ _id: new Types.ObjectId(String(account._id)), status: 'passed' })).toBe(1);
  });
});
