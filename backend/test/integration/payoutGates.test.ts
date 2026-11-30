import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Payout } from '../../src/models/Payout';
import { Payment } from '../../src/models/Payment';
import { Position } from '../../src/models/Position';
import { RiskScore } from '../../src/models/RiskScore';
import { LedgerEntry } from '../../src/models/LedgerEntry';
import { User } from '../../src/models/User';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { RuleEngineService } from '../../src/modules/rule-engine/ruleEngine.service';
import { AuthPayload } from '../../src/common/types/express';

const REVIEWER = String(new Types.ObjectId());
const PAYER = String(new Types.ObjectId());
let seq = 0;

async function seed(balance = 110000, overrides: Record<string, unknown> = {}) {
  seq += 1;
  const user = await User.create({ fullName: 'Gate Trader', email: `gate${seq}@example.com`, passwordHash: 'x', role: 'trader', isEmailVerified: true, kycStatus: 'approved' });
  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: `GATE-${seq}`,
    tradingLogin: `gate-${seq}`,
    tradingPasswordHash: 'x',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: { ...buildRuleSet('standard', 'two_step'), minTradingDays: 0 },
    accountSize: 100000,
    initialBalance: 100000,
    balance,
    equity: balance,
    highestEquity: balance,
    dayStartEquity: balance,
    dayStartDate: new Date().toISOString().slice(0, 10),
    phaseStartBalance: 100000,
    phaseStartedAt: new Date(),
    phase: 'funded',
    status: 'active',
    payoutEligible: true,
    profitSplit: 80,
    ...overrides,
  });
  const auth: AuthPayload = { sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 };
  return { user, account, auth };
}

async function approved(account: { _id: unknown; userId: unknown }, requestedAmount = 5000) {
  return Payout.create({
    userId: account.userId,
    tradingAccountId: account._id,
    requestedAmount,
    profitSplitPercent: 80,
    traderShare: requestedAmount * 0.8,
    firmShare: requestedAmount * 0.2,
    equityAtRequest: 110000,
    status: 'approved',
    reviewedBy: REVIEWER,
  });
}

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

describe('requesting a payout', () => {
  it('refuses a staff member requesting on a trader\'s account', async () => {
    const { account } = await seed();
    const staff: AuthPayload = { sub: PAYER, role: 'admin', email: 'staff@example.com', tokenVersion: 0 };
    await expect(PayoutService.requestPayout(String(account._id), 1000, 'bank_transfer', 'ATTACKER-ACC', staff)).rejects.toThrow(/not found/i);
  });

  it('refuses while the published minimum trading days are unmet', async () => {
    const { account, auth } = await seed(110000, { ruleSet: { ...buildRuleSet('standard', 'two_step'), minTradingDays: 5 } });
    await expect(PayoutService.requestPayout(String(account._id), 1000, 'bank_transfer', 'ACC-1234', auth)).rejects.toThrow(/5 trading days/);
    expect((await PayoutService.getEligibility(String(account._id))).eligible).toBe(false);
  });

  it('refuses with open positions, whose losses the balance does not show', async () => {
    const { account, auth } = await seed();
    await Position.create({ tradingAccountId: account._id, userId: account.userId, symbol: 'EURUSD', side: 'buy', orderType: 'market', status: 'open', lotSize: 1, openPrice: 1.1, openedAt: new Date() });
    await expect(PayoutService.requestPayout(String(account._id), 1000, 'bank_transfer', 'ACC-1234', auth)).rejects.toThrow(/open positions/);
  });

  it('flags a destination that differs from the last paid payout', async () => {
    const { account, auth } = await seed();
    await Payout.create({ userId: account.userId, tradingAccountId: account._id, requestedAmount: 1, profitSplitPercent: 80, traderShare: 1, firmShare: 0, equityAtRequest: 1, status: 'paid', paidAt: new Date(), balanceDebited: true, payoutDestination: 'OLD-ACC' });
    const payout = await PayoutService.requestPayout(String(account._id), 1000, 'bank_transfer', 'NEW-ACC', auth);
    expect(payout.destinationChanged).toBe(true);
  });
});

describe('paying a payout', () => {
  it('debits the balance, moves every baseline with it, and writes a ledger entry', async () => {
    const { account } = await seed();
    const payout = await approved(account);

    await PayoutService.markPaid(String(payout._id), PAYER, 'UTR-1');

    const stored = await TradingAccount.findById(account._id);
    expect(stored?.balance).toBe(105000);
    expect(stored?.equity).toBe(105000);
    expect(stored?.dayStartEquity).toBe(105000);
    expect((await Payout.findById(payout._id))?.paymentReference).toBe('UTR-1');
    expect(await LedgerEntry.countDocuments({ tradingAccountId: account._id, type: 'PAYOUT_DEBIT', amount: -5000 })).toBe(1);

    // Taking a payout is not a loss: evaluation must leave the account active.
    await RuleEngineService.evaluateAccount(String(account._id));
    expect((await TradingAccount.findById(account._id))?.status).toBe('active');
  });

  it('never double-counts: a debited payout leaves available profit correct', async () => {
    const { account } = await seed();
    const payout = await approved(account);
    await PayoutService.markPaid(String(payout._id), PAYER, 'UTR-1');
    // 105,000 - 100,000 - 5,000 reserve.
    expect((await PayoutService.getEligibility(String(account._id))).availableProfit).toBe(0);
  });

  it('still subtracts an older paid payout that never left the balance', async () => {
    const { account } = await seed(112000);
    await Payout.create({ userId: account.userId, tradingAccountId: account._id, requestedAmount: 5000, profitSplitPercent: 80, traderShare: 4000, firmShare: 1000, equityAtRequest: 1, status: 'paid', paidAt: new Date() });
    expect((await PayoutService.getEligibility(String(account._id))).availableProfit).toBe(2000);
  });

  it('stops the approver from also paying', async () => {
    const { account } = await seed();
    const payout = await approved(account);
    await expect(PayoutService.markPaid(String(payout._id), REVIEWER, 'UTR-1')).rejects.toThrow(/approved a payout/);
  });

  it.each(['breached', 'suspended', 'frozen'])('refuses on a %s account even if the amount fits', async (status) => {
    const { account } = await seed();
    const payout = await approved(account);
    await TradingAccount.updateOne({ _id: account._id }, { status });
    await expect(PayoutService.markPaid(String(payout._id), PAYER, 'UTR-1')).rejects.toThrow(/can't proceed/);
  });

  it('refuses for a suspended trader', async () => {
    const { user, account } = await seed();
    const payout = await approved(account);
    await User.updateOne({ _id: user._id }, { status: 'suspended' });
    await expect(PayoutService.markPaid(String(payout._id), PAYER, 'UTR-1')).rejects.toThrow(/not active/);
  });

  it('refuses when the purchase behind the lineage was disputed', async () => {
    const { user, account: passed } = await seed(100000, { status: 'passed', phase: 'phase_1' });
    const { account: funded } = await seed(110000, { userId: user._id, originAccountId: passed._id });
    await Payment.create({ userId: user._id, tradingAccountId: passed._id, provider: 'razorpay', idempotencyKey: `k${seq}`, purpose: 'challenge_purchase', amount: 500, currency: 'USD', status: 'succeeded', invoiceNumber: `I${seq}`, disputedAt: new Date() });
    const payout = await approved(funded);
    await expect(PayoutService.markPaid(String(payout._id), PAYER, 'UTR-1')).rejects.toThrow(/refunded or disputed/);
  });

  it('holds a high-risk trader for a super admin, who can decide', async () => {
    const { user, account } = await seed();
    await RiskScore.create({ userId: user._id, score: 80, level: 'high', lastEvaluatedAt: new Date() });
    const payout = await approved(account);

    await expect(PayoutService.markPaid(String(payout._id), PAYER, 'UTR-1', 'admin')).rejects.toThrow(/super admin/);
    await expect(PayoutService.markPaid(String(payout._id), PAYER, 'UTR-1', 'super_admin')).resolves.toBeTruthy();
  });
});

describe('scaling', () => {
  it('creates no withdrawable profit', async () => {
    const { account } = await seed(110000, {
      accountKind: 'live',
      challengeType: 'instant_funding',
      scalingEnabled: true,
      scalingLevel: 0,
      scalingCycleStartAt: new Date(Date.now() - 70 * 24 * 60 * 60 * 1000),
      scalingCycleStartBalance: 100000,
    });
    await Payout.create({ userId: account.userId, tradingAccountId: account._id, requestedAmount: 5000, profitSplitPercent: 80, traderShare: 4000, firmShare: 1000, equityAtRequest: 1, status: 'paid', paidAt: new Date() });
    expect((await PayoutService.getEligibility(String(account._id))).availableProfit).toBe(0);

    const scaled = await RuleEngineService.evaluateScaling(String(account._id));

    expect(scaled.accountSize).toBe(125000);
    expect((await PayoutService.getEligibility(String(account._id))).availableProfit).toBe(0);
  });
});
