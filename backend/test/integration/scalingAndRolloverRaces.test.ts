import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { TradingAccount } from '../../src/models/TradingAccount';
import { RuleEngineService } from '../../src/modules/rule-engine/ruleEngine.service';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';

beforeAll(async () => {
  await startTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

afterEach(async () => {
  await clearTestDb();
});

async function seedScalableAccount(overrides: Record<string, unknown> = {}) {
  const user = await User.create({ fullName: 'Trader', email: `trader-${Date.now()}-${Math.random()}@example.com`, passwordHash: 'x', role: 'trader' });

  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: `FN-SCALE-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `TRD${Math.floor(Math.random() * 1e8)}`,
    tradingPasswordHash: 'x',
    accountKind: 'live',
    challengeType: 'instant_funding',
    ruleSetKey: 'standard',
    ruleSet: buildRuleSet('standard', 'live'),
    accountSize: 50000,
    initialBalance: 50000,
    balance: 11500,
    equity: 11500,
    highestEquity: 11500,
    dayStartEquity: 11500,
    dayStartDate: '2026-01-01',
    phaseStartBalance: 50000,
    phase: 'funded',
    status: 'active',
    payoutEligible: true,
    profitSplit: 80,
    scalingLevel: 0,
    // 40 days ago comfortably satisfies hasCompletedFullCalendarMonth.
    scalingCycleStartAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
    scalingCycleStartBalance: 10000,
    ...overrides,
  });

  return { user, account };
}

describe('RuleEngineService.evaluateScaling', () => {
  it('adds capital without inflating profit, and bumps profitSplit/scalingLevel on a clean, eligible cycle', async () => {
    const { account } = await seedScalableAccount();

    const result = await RuleEngineService.evaluateScaling(String(account._id));

    expect(result.accountSize).toBe(62500); // 50000 * 1.25
    expect(result.initialBalance).toBe(62500);
    expect(result.balance).toBe(24000); // 11500 + the 12500 of added capital
    expect(result.equity).toBe(24000);
    expect(result.profitSplit).toBe(85);
    expect(result.scalingLevel).toBe(1);
    // New cycle baseline is the post-resize balance, not the pre-resize one.
    expect(result.scalingCycleStartBalance).toBe(24000);
  });

  it('resets the cycle without resizing when growth is below the threshold', async () => {
    const { account } = await seedScalableAccount({ balance: 10200, equity: 10200 }); // 2% growth, below 10%

    const result = await RuleEngineService.evaluateScaling(String(account._id));

    expect(result.accountSize).toBe(50000);
    expect(result.scalingLevel).toBe(0);
    expect(result.profitSplit).toBe(80);
    // Cycle still resets to the current balance even when not eligible.
    expect(result.scalingCycleStartBalance).toBe(10200);
  });

  // Regression: evaluateScaling previously loaded the account, multiplied
  // every dollar field in memory, then called .save() - a plain
  // read-modify-write. If a trade closed on the account between that read
  // and the save (closePositionCore.ts credits balance via an atomic $inc),
  // the save would overwrite the $inc with a stale ratio-multiplied balance
  // computed before the trade's PnL was ever applied. It's now a CAS'd
  // atomic update that skips the cycle's mutation entirely (rather than
  // corrupting anything) if balance changed underneath it.
  it('skips the cycle instead of discarding a concurrent balance change from a trade closing mid-evaluation', async () => {
    const { account } = await seedScalableAccount();

    const realFindById = TradingAccount.findById.bind(TradingAccount);
    const spy = vi.spyOn(TradingAccount, 'findById').mockImplementationOnce(((id: unknown) =>
      realFindById(id as string).then(async (doc) => {
        // Simulate a trade closing in the gap between evaluateScaling's
        // internal read and its eventual write, via the same atomic $inc
        // closePositionCore.ts uses on a real trade close.
        await TradingAccount.findByIdAndUpdate(id as string, { $inc: { balance: 500 } });
        return doc;
      })) as typeof TradingAccount.findById);

    const result = await RuleEngineService.evaluateScaling(String(account._id));
    spy.mockRestore();

    expect(result.scalingLevel).toBe(0);
    const persisted = await TradingAccount.findById(account._id);
    // The concurrent $inc survives untouched - not overwritten by a stale
    // ratio-multiplied value, and not doubled/miscounted either.
    expect(persisted!.balance).toBe(12000); // 11500 + 500
    expect(persisted!.accountSize).toBe(50000); // resize skipped, not silently applied on stale data
  });
});

describe('RuleEngineService.rolloverDailyBaseline', () => {
  // Regression: rolloverDailyBaseline previously read the account, copied
  // account.equity into dayStartEquity in memory, then called .save() - if
  // equity changed between the read and the save, the save would write a
  // stale dayStartEquity even though equity itself wasn't part of the same
  // save (since only paths modified on the in-memory doc get written), and
  // it had no way to reflect a same-instant equity change. It's now a
  // single atomic update that references the account's own current equity
  // field server-side, so there's no read-then-write gap to race at all.
  it('sets dayStartEquity from whatever equity is in the DB at write time', async () => {
    const { account } = await seedScalableAccount({ equity: 10000, dayStartEquity: 9000 });
    await TradingAccount.findByIdAndUpdate(account._id, { $set: { equity: 10500 } });

    await RuleEngineService.rolloverDailyBaseline(String(account._id));

    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.dayStartEquity).toBe(10500);
  });

  it('does not touch a non-active account', async () => {
    const { account } = await seedScalableAccount({ status: 'suspended', equity: 10000, dayStartEquity: 9000 });

    await RuleEngineService.rolloverDailyBaseline(String(account._id));

    const persisted = await TradingAccount.findById(account._id);
    expect(persisted!.dayStartEquity).toBe(9000);
  });
});
