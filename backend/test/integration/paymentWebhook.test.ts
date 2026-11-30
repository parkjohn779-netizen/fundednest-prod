import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import Stripe from 'stripe';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { ChallengePlan } from '../../src/models/ChallengePlan';
import { Payment } from '../../src/models/Payment';
import { TradingAccount } from '../../src/models/TradingAccount';
import { PaymentsService } from '../../src/modules/payments/payments.service';

beforeAll(async () => {
  await startTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

afterEach(async () => {
  await clearTestDb();
});

async function seedUserAndPlan() {
  const user = await User.create({
    fullName: 'Jane Trader',
    email: 'jane@example.com',
    passwordHash: 'x',
    role: 'trader',
  });

  const plan = await ChallengePlan.create({
    name: '$10K — 2 Step',
    challengeType: 'two_step',
    accountSize: 10000,
    priceUsd: 3500,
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

function fakeSession(paymentId: string, purpose: string, overrides: Partial<Stripe.Checkout.Session> = {}) {
  return {
    id: 'cs_test_123',
    payment_intent: 'pi_test_123',
    metadata: { paymentId, purpose },
    ...overrides,
  } as unknown as Stripe.Checkout.Session;
}

describe('payment webhook -> account provisioning (idempotent)', () => {
  it('creates exactly one trading account from a verified challenge purchase', async () => {
    const { user, plan } = await seedUserAndPlan();

    const payment = await Payment.create({
      userId: user._id,
      provider: 'stripe',
      idempotencyKey: 'idem_1',
      purpose: 'challenge_purchase',
      challengePlanId: plan._id,
      amount: plan.priceUsd,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: 'INV_TEST_1',
    });

    await PaymentsService.fulfillCheckoutSession(fakeSession(String(payment._id), 'challenge_purchase'), 'evt_1');

    const updatedPayment = await Payment.findById(payment._id);
    expect(updatedPayment?.status).toBe('succeeded');
    expect(updatedPayment?.webhookEventIds).toContain('evt_1');

    const accounts = await TradingAccount.find({ userId: user._id });
    expect(accounts).toHaveLength(1);
    expect(accounts[0].accountSize).toBe(10000);
    expect(accounts[0].challengeType).toBe('two_step');
    expect(accounts[0].ruleSet.profitTargetPhase1).toBe(8);
  });

  it('does not double-provision when the same webhook event is replayed', async () => {
    const { user, plan } = await seedUserAndPlan();

    const payment = await Payment.create({
      userId: user._id,
      provider: 'stripe',
      idempotencyKey: 'idem_2',
      purpose: 'challenge_purchase',
      challengePlanId: plan._id,
      amount: plan.priceUsd,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: 'INV_TEST_2',
    });

    const session = fakeSession(String(payment._id), 'challenge_purchase');
    await PaymentsService.fulfillCheckoutSession(session, 'evt_replayed');
    await PaymentsService.fulfillCheckoutSession(session, 'evt_replayed'); // Stripe retries with the same event id

    const accounts = await TradingAccount.find({ userId: user._id });
    expect(accounts).toHaveLength(1);
  });

  it('does not double-provision when a second distinct event arrives after payment already succeeded', async () => {
    const { user, plan } = await seedUserAndPlan();

    const payment = await Payment.create({
      userId: user._id,
      provider: 'stripe',
      idempotencyKey: 'idem_3',
      purpose: 'challenge_purchase',
      challengePlanId: plan._id,
      amount: plan.priceUsd,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: 'INV_TEST_3',
    });

    const session = fakeSession(String(payment._id), 'challenge_purchase');
    await PaymentsService.fulfillCheckoutSession(session, 'evt_a');
    await PaymentsService.fulfillCheckoutSession(session, 'evt_b'); // different event id, same session/payment

    const accounts = await TradingAccount.find({ userId: user._id });
    expect(accounts).toHaveLength(1);
  });

  it('does not double-provision when the same event is delivered concurrently (Stripe retry racing the still-in-flight original)', async () => {
    const { user, plan } = await seedUserAndPlan();

    const payment = await Payment.create({
      userId: user._id,
      provider: 'stripe',
      idempotencyKey: 'idem_concurrent',
      purpose: 'challenge_purchase',
      challengePlanId: plan._id,
      amount: plan.priceUsd,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: 'INV_TEST_CONCURRENT',
    });

    const session = fakeSession(String(payment._id), 'challenge_purchase');
    // The sequential tests above only prove the guard works when one call
    // has already fully finished (including provisionForPayment) before
    // the next starts - a plain findById + save is a check-then-act race
    // across two awaits, and provisionForPayment (account creation, email,
    // referral qualification) is exactly the kind of work slow enough for
    // Stripe's real retry-on-timeout behavior to land a duplicate delivery
    // while the first is still in flight. Firing both concurrently is what
    // actually exercises that race, which the atomic findOneAndUpdate CAS
    // (not the earlier read-then-write) is what closes.
    await Promise.all([
      PaymentsService.fulfillCheckoutSession(session, 'evt_concurrent'),
      PaymentsService.fulfillCheckoutSession(session, 'evt_concurrent'),
    ]);

    const accounts = await TradingAccount.find({ userId: user._id });
    expect(accounts).toHaveLength(1);

    const updatedPayment = await Payment.findById(payment._id);
    expect(updatedPayment?.webhookEventIds.filter((id) => id === 'evt_concurrent')).toHaveLength(1);
  });

  it('is a no-op when the payment record referenced by metadata does not exist', async () => {
    await expect(
      PaymentsService.fulfillCheckoutSession(fakeSession(new Types.ObjectId().toString(), 'challenge_purchase'), 'evt_missing'),
    ).resolves.toBeUndefined();
  });
});
