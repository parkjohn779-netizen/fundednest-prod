import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { ChallengePlan } from '../../src/models/ChallengePlan';
import { Payment } from '../../src/models/Payment';
import { TradingAccount } from '../../src/models/TradingAccount';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { AccountsService } from '../../src/modules/accounts/accounts.service';

vi.mock('../../src/modules/payments/razorpay.client', () => ({
  razorpayClient: { payments: { refund: vi.fn(async () => ({ id: 'rfnd_admin', amount: 4990000 })) } },
}));

beforeAll(startTestDb);
afterAll(stopTestDb);
afterEach(clearTestDb);

let seq = 0;

async function seedAccount(overrides: Record<string, unknown> = {}) {
  seq += 1;
  const user = await User.create({ fullName: 'Jane Trader', email: `jane${seq}@example.com`, passwordHash: 'x', role: 'trader' });
  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: `A${seq}`,
    tradingLogin: `L${seq}`,
    tradingPasswordHash: 'x',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: { profitTargetPhase1: 8, dailyLossPercent: 5, totalLossPercent: 10, minTradingDays: 0, consistencyRulePercent: 40, maxPositions: 10, maxLotSize: 5, newsTradingAllowed: true },
    accountSize: 100000,
    initialBalance: 100000,
    balance: 100000,
    equity: 100000,
    leverage: 100,
    profitSplit: 80,
    phase: 'phase_1',
    status: 'active',
    highestEquity: 100000,
    dayStartEquity: 100000,
    dayStartDate: '2026-11-02',
    phaseStartBalance: 100000,
    phaseStartedAt: new Date(),
    ...overrides,
  });
  return { user, account };
}

async function seedPayment(userId: unknown, tradingAccountId: unknown, overrides: Record<string, unknown> = {}) {
  seq += 1;
  return Payment.create({
    userId,
    tradingAccountId,
    provider: 'razorpay',
    providerPaymentIntentId: `pay_${seq}`,
    idempotencyKey: `key${seq}`,
    purpose: 'challenge_purchase',
    amount: 520,
    currency: 'USD',
    status: 'succeeded',
    invoiceNumber: `INV${seq}`,
    ...overrides,
  });
}

describe('reversing a payment', () => {
  it('treats a rounded INR refund as full, so the account is suspended', async () => {
    const { user, account } = await seedAccount();
    const payment = await seedPayment(user._id, account._id);

    // $520 charges ₹49,900, which converts back to $519.79.
    await PaymentsService.recordRefundFromRazorpayWebhook(
      { id: 'rfnd_1', payment_id: payment.providerPaymentIntentId!, amount: 4990000 },
      { id: payment.providerPaymentIntentId! },
    );

    expect((await Payment.findById(payment._id))?.status).toBe('refunded');
    expect((await TradingAccount.findById(account._id))?.status).toBe('suspended');
  });

  it('leaves a real partial refund alone', async () => {
    const { user, account } = await seedAccount();
    const payment = await seedPayment(user._id, account._id);

    await PaymentsService.recordRefundFromRazorpayWebhook(
      { id: 'rfnd_1', payment_id: payment.providerPaymentIntentId!, amount: 1000000 },
      { id: payment.providerPaymentIntentId! },
    );

    expect((await Payment.findById(payment._id))?.status).toBe('partially_refunded');
    expect((await TradingAccount.findById(account._id))?.status).toBe('active');
  });

  it('suspends the funded successor, not just the passed account the payment points at', async () => {
    const { user, account: passed } = await seedAccount({ status: 'passed' });
    const { account: funded } = await seedAccount({ userId: user._id, phase: 'funded', originAccountId: passed._id, previousAccountId: passed._id });
    const payment = await seedPayment(user._id, passed._id);

    await PaymentsService.reverseFulfilment(payment, 'refunded');

    expect((await TradingAccount.findById(funded._id))?.status).toBe('suspended');
    expect((await TradingAccount.findById(passed._id))?.status).toBe('passed');
  });

  it('suspends on an admin refund, whose webhook is a no-op', async () => {
    const { user, account } = await seedAccount();
    const payment = await seedPayment(user._id, account._id);

    await PaymentsService.refundPayment(String(payment._id), String(new Types.ObjectId()));

    expect((await TradingAccount.findById(account._id))?.status).toBe('suspended');
  });

  it('suspends when a dispute opens, once per dispute', async () => {
    const { user, account } = await seedAccount();
    const payment = await seedPayment(user._id, account._id);

    await PaymentsService.recordDispute(payment.providerPaymentIntentId!, 'disp_1');
    await PaymentsService.recordDispute(payment.providerPaymentIntentId!, 'disp_1');

    const stored = await Payment.findById(payment._id);
    expect(stored?.disputedAt).toBeInstanceOf(Date);
    expect(stored?.webhookEventIds.filter((id) => id === 'disp_1')).toHaveLength(1);
    expect((await TradingAccount.findById(account._id))?.status).toBe('suspended');
  });

  it('only removes the flag when Loss Protection is refunded', async () => {
    const { user, account } = await seedAccount({ lossProtection: true });
    const payment = await seedPayment(user._id, account._id, { purpose: 'loss_protection', amount: 10 });

    await PaymentsService.reverseFulfilment(payment, 'refunded');

    const stored = await TradingAccount.findById(account._id);
    expect(stored?.status).toBe('active');
    expect(stored?.lossProtection).toBe(false);
  });
});

describe('reset purchases', () => {
  it.each(['suspended', 'frozen', 'closed', 'passed'])('refuses checkout on a %s account', async (status) => {
    const { user, account } = await seedAccount({ status });
    await expect(
      PaymentsService.createCheckout({ userId: String(user._id), purpose: 'reset_purchase', tradingAccountId: String(account._id) }),
    ).rejects.toThrow(/can't be reset/);
  });

  it('never reactivates a suspended account, even if it got past checkout', async () => {
    const { account } = await seedAccount({ status: 'suspended' });
    await expect(AccountsService.applyResetPurchase(String(account._id))).rejects.toThrow(/can't be reset/);
    expect((await TradingAccount.findById(account._id))?.status).toBe('suspended');
  });
});

describe('recovering stuck paid orders', () => {
  async function seedPlan() {
    return ChallengePlan.create({
      name: '$10K', challengeType: 'two_step', accountSize: 10000, priceUsd: 100, ruleSetKey: 'standard',
      profitTargetPhase1: 8, profitTargetPhase2: 5, dailyLossPercent: 5, totalLossPercent: 10, minTradingDays: 3,
      consistencyRulePercent: 40, maxPositions: 10, maxLotSize: 5,
    });
  }

  async function makeStale(paymentId: unknown) {
    await Payment.collection.updateOne({ _id: paymentId as Types.ObjectId }, { $set: { updatedAt: new Date(Date.now() - 60 * 60 * 1000) } });
  }

  it('provisions the account a charged customer never received', async () => {
    const { user } = await seedAccount();
    const plan = await seedPlan();
    const payment = await seedPayment(user._id, undefined, { challengePlanId: plan._id, provisioningState: 'pending' });
    await makeStale(payment._id);

    expect(await PaymentsService.retryStuckProvisioning()).toBe(1);

    const stored = await Payment.findById(payment._id);
    expect(stored?.provisioningState).toBe('done');
    expect(await TradingAccount.countDocuments({ sourcePaymentId: payment._id })).toBe(1);
  });

  it('links the existing account rather than creating a second one', async () => {
    const { user } = await seedAccount();
    const plan = await seedPlan();
    const payment = await seedPayment(user._id, undefined, { challengePlanId: plan._id, provisioningState: 'pending' });
    const { account } = await seedAccount({ userId: user._id, sourcePaymentId: payment._id });
    await makeStale(payment._id);

    await PaymentsService.retryStuckProvisioning();

    expect(await TradingAccount.countDocuments({ sourcePaymentId: payment._id })).toBe(1);
    expect(String((await Payment.findById(payment._id))?.tradingAccountId)).toBe(String(account._id));
  });

  it('does not re-apply add-ons', async () => {
    const { user, account } = await seedAccount({ balance: 90000 });
    const payment = await seedPayment(user._id, account._id, { purpose: 'reset_purchase', provisioningState: 'pending' });
    await makeStale(payment._id);

    expect(await PaymentsService.retryStuckProvisioning()).toBe(0);
    expect((await TradingAccount.findById(account._id))?.balance).toBe(90000);
  });
});
