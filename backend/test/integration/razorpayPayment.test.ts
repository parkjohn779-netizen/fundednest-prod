import crypto from 'crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { ChallengePlan } from '../../src/models/ChallengePlan';
import { Payment } from '../../src/models/Payment';
import { TradingAccount } from '../../src/models/TradingAccount';
import { env } from '../../src/config/env';

const ordersCreate = vi.fn();
const paymentsRefund = vi.fn();

vi.mock('../../src/modules/payments/razorpay.client', () => ({
  razorpayClient: {
    orders: { create: (...args: unknown[]) => ordersCreate(...args) },
    payments: { refund: (...args: unknown[]) => paymentsRefund(...args) },
  },
}));

const { PaymentsService } = await import('../../src/modules/payments/payments.service');

beforeAll(async () => {
  await startTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

afterEach(async () => {
  await clearTestDb();
  ordersCreate.mockReset();
  paymentsRefund.mockReset();
});

async function seedUserAndPlan(priceUsd = 59) {
  const user = await User.create({
    fullName: 'Jane Trader',
    email: 'jane-razorpay@example.com',
    passwordHash: 'x',
    role: 'trader',
  });

  const plan = await ChallengePlan.create({
    name: '$10K — 2 Step',
    challengeType: 'two_step',
    accountSize: 10000,
    priceUsd,
    ruleSetKey: 'standard',
    profitTargetPhase1: 8,
    profitTargetPhase2: 5,
    dailyLossPercent: 5,
    totalLossPercent: 10,
    minTradingDays: 3,
    consistencyRulePercent: 40,
    maxPositions: 10,
    maxLotSize: 5,
  });

  return { user, plan };
}

function signWebhookBody(body: string) {
  return crypto.createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
}

describe('Razorpay checkout order creation', () => {
  it('creates a pending USD-denominated Payment and an INR order at the fixed conversion rate', async () => {
    const { user, plan } = await seedUserAndPlan(59);
    ordersCreate.mockResolvedValue({ id: 'order_test_123' });

    const result = await PaymentsService.createCheckout({ userId: String(user._id), purpose: 'challenge_purchase', challengePlanId: String(plan._id) });

    expect(result.free).toBe(false);
    if (result.free) throw new Error('expected a paid order');

    // $59 * 96 = 5664, rounded to the nearest ₹100 = 5700 -> 570000 paise.
    expect(result.amountUsd).toBe(59);
    expect(result.amountInrPaise).toBe(570000);
    expect(result.orderId).toBe('order_test_123');
    expect(ordersCreate).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 570000, currency: 'INR' }),
    );

    const payment = await Payment.findById(result.paymentId);
    expect(payment?.provider).toBe('razorpay');
    expect(payment?.currency).toBe('USD');
    expect(payment?.amount).toBe(59);
    expect(payment?.status).toBe('pending');
    expect(payment?.providerSessionId).toBe('order_test_123');
  });
});

describe('Razorpay payment fulfillment (idempotent)', () => {
  it('creates exactly one trading account from a captured payment', async () => {
    const { user, plan } = await seedUserAndPlan();
    const payment = await Payment.create({
      userId: user._id,
      provider: 'razorpay',
      idempotencyKey: 'idem_rzp_1',
      purpose: 'challenge_purchase',
      challengePlanId: plan._id,
      amount: plan.priceUsd,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: 'INV_RZP_1',
      providerSessionId: 'order_1',
    });

    await PaymentsService.fulfillRazorpayPayment({ id: 'pay_1', order_id: 'order_1' });

    const updated = await Payment.findById(payment._id);
    expect(updated?.status).toBe('succeeded');
    expect(updated?.webhookEventIds).toContain('pay_1');

    const accounts = await TradingAccount.find({ userId: user._id });
    expect(accounts).toHaveLength(1);
  });

  it('does not double-provision when the same payment id is delivered concurrently', async () => {
    const { user, plan } = await seedUserAndPlan();
    await Payment.create({
      userId: user._id,
      provider: 'razorpay',
      idempotencyKey: 'idem_rzp_concurrent',
      purpose: 'challenge_purchase',
      challengePlanId: plan._id,
      amount: plan.priceUsd,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: 'INV_RZP_CONCURRENT',
      providerSessionId: 'order_concurrent',
    });

    await Promise.all([
      PaymentsService.fulfillRazorpayPayment({ id: 'pay_concurrent', order_id: 'order_concurrent' }),
      PaymentsService.fulfillRazorpayPayment({ id: 'pay_concurrent', order_id: 'order_concurrent' }),
    ]);

    const accounts = await TradingAccount.find({ userId: user._id });
    expect(accounts).toHaveLength(1);
  });
});

describe('Razorpay webhook signature verification', () => {
  it('rejects a payload with an invalid signature', async () => {
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_x' } } } });
    await expect(PaymentsService.handleRazorpayWebhook(Buffer.from(body), 'not-a-real-signature')).rejects.toThrow();
  });

  it('accepts and processes a validly signed payment.captured event', async () => {
    const { user, plan } = await seedUserAndPlan();
    await Payment.create({
      userId: user._id,
      provider: 'razorpay',
      idempotencyKey: 'idem_rzp_webhook',
      purpose: 'challenge_purchase',
      challengePlanId: plan._id,
      amount: plan.priceUsd,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: 'INV_RZP_WEBHOOK',
      providerSessionId: 'order_webhook',
    });

    const body = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_webhook', order_id: 'order_webhook' } } },
    });
    const signature = signWebhookBody(body);

    await expect(PaymentsService.handleRazorpayWebhook(Buffer.from(body), signature)).resolves.toEqual({ received: true });

    const accounts = await TradingAccount.find({ userId: user._id });
    expect(accounts).toHaveLength(1);
  });
});

describe('Razorpay refunds', () => {
  it('converts a USD refund amount to INR paise at the fixed rate and updates refundedAmount in USD', async () => {
    const { user, plan } = await seedUserAndPlan(59);
    const payment = await Payment.create({
      userId: user._id,
      provider: 'razorpay',
      idempotencyKey: 'idem_rzp_refund',
      purpose: 'challenge_purchase',
      challengePlanId: plan._id,
      amount: 59,
      currency: 'USD',
      status: 'succeeded',
      invoiceNumber: 'INV_RZP_REFUND',
      providerPaymentIntentId: 'pay_refund_target',
    });

    paymentsRefund.mockResolvedValue({ id: 'rfnd_test_1', amount: 570000 });

    const admin = await User.create({ fullName: 'Admin', email: 'admin-razorpay@example.com', passwordHash: 'x', role: 'admin' });
    const updated = await PaymentsService.refundPayment(String(payment._id), String(admin._id), 59, 'customer request');

    expect(paymentsRefund).toHaveBeenCalledWith('pay_refund_target', { amount: 570000 });
    expect(updated.status).toBe('refunded');
    expect(updated.refundedAmount).toBeCloseTo(59, 2);
  });

  it('does not double-count a refund when its own webhook arrives after the admin already refunded it', async () => {
    const { user, plan } = await seedUserAndPlan(59);
    const payment = await Payment.create({
      userId: user._id,
      provider: 'razorpay',
      idempotencyKey: 'idem_rzp_refund_webhook',
      purpose: 'challenge_purchase',
      challengePlanId: plan._id,
      amount: 59,
      currency: 'USD',
      status: 'succeeded',
      invoiceNumber: 'INV_RZP_REFUND_WEBHOOK',
      providerPaymentIntentId: 'pay_refund_webhook_target',
    });

    // Admin refunds $30 of $59 through the admin panel.
    paymentsRefund.mockResolvedValue({ id: 'rfnd_test_2', amount: 300000 });
    const admin = await User.create({ fullName: 'Admin', email: 'admin-razorpay-2@example.com', passwordHash: 'x', role: 'admin' });
    const afterAdminRefund = await PaymentsService.refundPayment(String(payment._id), String(admin._id), 30, 'partial refund');

    expect(afterAdminRefund.refundedAmount).toBeCloseTo(30, 2);
    expect(afterAdminRefund.status).toBe('partially_refunded');
    expect(afterAdminRefund.webhookEventIds).toContain('rfnd_test_2');

    // Razorpay's refund.processed webhook for that exact same refund arrives
    // afterward - it must be a no-op, not a second $30 added on top.
    await PaymentsService.recordRefundFromRazorpayWebhook(
      { id: 'rfnd_test_2', payment_id: 'pay_refund_webhook_target', amount: 300000 },
      { id: 'pay_refund_webhook_target' },
    );

    const afterWebhook = await Payment.findById(payment._id);
    expect(afterWebhook?.refundedAmount).toBeCloseTo(30, 2);
    expect(afterWebhook?.status).toBe('partially_refunded');
  });

  it('does not double-count when the same refund webhook is delivered twice concurrently', async () => {
    const { user, plan } = await seedUserAndPlan(59);
    const payment = await Payment.create({
      userId: user._id,
      provider: 'razorpay',
      idempotencyKey: 'idem_rzp_refund_concurrent',
      purpose: 'challenge_purchase',
      challengePlanId: plan._id,
      amount: 59,
      currency: 'USD',
      status: 'succeeded',
      invoiceNumber: 'INV_RZP_REFUND_CONCURRENT',
      providerPaymentIntentId: 'pay_refund_concurrent_target',
    });

    await Promise.all([
      PaymentsService.recordRefundFromRazorpayWebhook(
        { id: 'rfnd_test_3', payment_id: 'pay_refund_concurrent_target', amount: 570000 },
        { id: 'pay_refund_concurrent_target' },
      ),
      PaymentsService.recordRefundFromRazorpayWebhook(
        { id: 'rfnd_test_3', payment_id: 'pay_refund_concurrent_target', amount: 570000 },
        { id: 'pay_refund_concurrent_target' },
      ),
    ]);

    // 570000 paise / 100 / 96 = 59.375 -> rounds to 59.38; this isn't a clean
    // round trip of the $59 charge (which itself rounded up to the nearest
    // ₹100 when converted the other direction), so the correct assertion
    // here is 59.38, not 59 - what matters is it's applied once, not twice
    // (twice would be ~118.75).
    const updated = await Payment.findById(payment._id);
    expect(updated?.refundedAmount).toBeCloseTo(59.38, 2);
    expect(updated?.status).toBe('refunded');
  });
});
