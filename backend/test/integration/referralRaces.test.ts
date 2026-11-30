import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { Referral } from '../../src/models/Referral';
import { Payment } from '../../src/models/Payment';
import { Notification } from '../../src/models/Notification';
import { ReferralService } from '../../src/modules/referrals/referral.service';

beforeAll(async () => {
  await startTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

afterEach(async () => {
  await clearTestDb();
});

async function seedReferral() {
  const referrer = await User.create({ fullName: 'Referrer', email: 'referrer@example.com', passwordHash: 'x', role: 'trader' });
  const referred = await User.create({ fullName: 'Referred', email: 'referred@example.com', passwordHash: 'x', role: 'trader' });
  const referral = await Referral.create({ referrerId: referrer._id, referredUserId: referred._id, status: 'pending', rewardAmount: 10 });
  return { referrer, referred, referral };
}

describe('ReferralService concurrency', () => {
  it('qualifies exactly once when two challenge-purchase successes for the same referred user land concurrently', async () => {
    const { referred, referral } = await seedReferral();

    // Two succeeded payments already exist by the time either call runs -
    // this reproduces "two Stripe webhooks landing concurrently" without
    // needing real webhook plumbing: both qualifyIfFirstPurchase calls will
    // count 2 prior successful purchases (>= 1 passes for both).
    await Payment.create([
      { userId: referred._id, provider: 'stripe', idempotencyKey: 'k1', purpose: 'challenge_purchase', amount: 100, currency: 'USD', status: 'succeeded', invoiceNumber: 'INV1' },
      { userId: referred._id, provider: 'stripe', idempotencyKey: 'k2', purpose: 'challenge_purchase', amount: 100, currency: 'USD', status: 'succeeded', invoiceNumber: 'INV2' },
    ]);

    await Promise.all([
      ReferralService.qualifyIfFirstPurchase(String(referred._id)),
      ReferralService.qualifyIfFirstPurchase(String(referred._id)),
    ]);

    const updated = await Referral.findById(referral._id);
    expect(updated?.status).toBe('qualified');

    const notifications = await Notification.countDocuments({ userId: referral.referrerId, category: 'system' });
    expect(notifications).toBe(1);
  });

  it('markPaid only lets one of two concurrent requests succeed', async () => {
    const { referral } = await seedReferral();
    await Referral.updateOne({ _id: referral._id }, { status: 'qualified', qualifiedAt: new Date() });
    await Payment.create({ userId: referral.referredUserId, provider: 'razorpay', idempotencyKey: 'sale-1', purpose: 'challenge_purchase', amount: 100, currency: 'USD', status: 'succeeded', invoiceNumber: 'SALE1' });
    const admin = await User.create({ fullName: 'Admin', email: 'admin4@example.com', passwordHash: 'x', role: 'admin' });

    const results = await Promise.all([
      ReferralService.markPaid(String(referral._id), String(admin._id)),
      ReferralService.markPaid(String(referral._id), String(admin._id)),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    const updated = await Referral.findById(referral._id);
    expect(updated?.status).toBe('paid');
  });
});
