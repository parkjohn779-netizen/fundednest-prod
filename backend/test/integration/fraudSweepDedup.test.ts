import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { FraudSignal } from '../../src/models/FraudSignal';
import { Notification } from '../../src/models/Notification';
import { FraudEngineService } from '../../src/modules/fraud-engine/fraudEngine.service';

async function seedUser() {
  return User.create({ fullName: 'Flagged Trader', email: `flagged-${Date.now()}@example.com`, passwordHash: 'hash', role: 'trader', isEmailVerified: true });
}

describe('FraudEngineService.evaluateUser review-queue alert dedup', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('only notifies admins once when the same user stays flagged across repeated sweeps', async () => {
    const user = await seedUser();
    const userId = String(user._id);

    // Two same-type signals combine (with the diminishing-per-repeat-type
    // formula) to a score comfortably past the 'high' (>=50) threshold, so
    // both evaluations below land the user in the review queue.
    await FraudSignal.create([
      { userId, type: 'identical_trade_pattern', weight: 35, evidence: {} },
      { userId, type: 'identical_trade_pattern', weight: 35, evidence: {} },
    ]);

    const first = await FraudEngineService.evaluateUser(userId);
    expect(first.level === 'high' || first.level === 'critical').toBe(true);

    // Mirrors the production fraud-sweep cron (backend/src/jobs/fraudSweep.job.ts),
    // which re-evaluates every active user every 15 minutes regardless of
    // whether they're already in the review queue.
    const second = await FraudEngineService.evaluateUser(userId);
    expect(second.level === 'high' || second.level === 'critical').toBe(true);

    const alertCount = await Notification.countDocuments({ userId, category: 'fraud_alert' });
    // Before the fix this was 2 (and would keep growing by one on every
    // future sweep, forever) - one in-app admin notification (and one
    // admin alert email) per NEW escalation into the review queue, not one
    // per re-confirmation of a score that was already flagged.
    expect(alertCount).toBe(1);
  });

  it('notifies again if the user leaves the review queue and later re-escalates', async () => {
    const user = await seedUser();
    const userId = String(user._id);

    await FraudSignal.create([
      { userId, type: 'identical_trade_pattern', weight: 35, evidence: {} },
      { userId, type: 'identical_trade_pattern', weight: 35, evidence: {} },
    ]);
    await FraudEngineService.evaluateUser(userId);

    // Admin suspends the user, which is the one existing path that clears
    // inReviewQueue (see FraudEngineService.suspendUser).
    await FraudEngineService.suspendUser(userId, String(user._id), 'test suspend');

    await FraudSignal.create([{ userId, type: 'identical_trade_pattern', weight: 35, evidence: {} }]);
    await FraudEngineService.evaluateUser(userId);

    const alertCount = await Notification.countDocuments({ userId, category: 'fraud_alert' });
    expect(alertCount).toBe(2);
  });
});
