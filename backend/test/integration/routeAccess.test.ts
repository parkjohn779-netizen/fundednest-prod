import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { createApp } from '../../src/app';
import { User } from '../../src/models/User';
import { Referral } from '../../src/models/Referral';
import { Payment } from '../../src/models/Payment';
import { DeviceSession } from '../../src/models/DeviceSession';
import { TradingAccount } from '../../src/models/TradingAccount';
import { env } from '../../src/config/env';
import { signAccessToken } from '../../src/modules/auth/jwt.util';
import { AuthService } from '../../src/modules/auth/auth.service';
import { ReferralService } from '../../src/modules/referrals/referral.service';
import { FraudEngineService } from '../../src/modules/fraud-engine/fraudEngine.service';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';

const app = createApp();
const ID = String(new Types.ObjectId());
let seq = 0;

async function tokenFor(role: string, overrides: Record<string, unknown> = {}) {
  seq += 1;
  const user = await User.create({ fullName: 'Route Test', email: `route${seq}@example.com`, passwordHash: 'x', role, ...overrides });
  return { user, token: signAccessToken({ sub: String(user._id), role: role as never, email: user.email, tokenVersion: 0 }) };
}

const ADMIN_ROUTES: [string, 'post' | 'get' | 'patch', string][] = [
  ['adjust balance', 'post', `/api/accounts/${ID}/adjust-balance`],
  ['gift account', 'post', '/api/accounts/admin/gift'],
  ['resize account', 'patch', `/api/accounts/${ID}/upgrade-downgrade`],
  ['refund', 'post', `/api/payments/${ID}/refund`],
  ['review payout', 'post', `/api/payouts/${ID}/review`],
  ['pay payout', 'post', `/api/payouts/${ID}/mark-paid`],
  ['historical payout', 'post', '/api/payouts/historical'],
];

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

describe('money routes', () => {
  it.each(ADMIN_ROUTES)('%s needs a login', async (_name, method, path) => {
    expect((await request(app)[method](path).send({})).status).toBe(401);
  });

  it.each(ADMIN_ROUTES)('%s refuses a trader', async (_name, method, path) => {
    const { token } = await tokenFor('trader');
    expect((await request(app)[method](path).set('Authorization', `Bearer ${token}`).send({})).status).toBe(403);
  });

  it.each(ADMIN_ROUTES)('%s refuses staff without 2FA', async (_name, method, path) => {
    const { token } = await tokenFor('super_admin');
    const res = await request(app)[method](path).set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('STAFF_2FA_REQUIRED');
  });

  it('requires a payment reference to mark a payout paid', async () => {
    const { token } = await tokenFor('super_admin', { twoFactorEnabled: true });
    const res = await request(app).post(`/api/payouts/${ID}/mark-paid`).set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(422);
  });
});

describe('webhooks', () => {
  it('refuses a Razorpay webhook with a bad signature', async () => {
    const before = env.RAZORPAY_WEBHOOK_SECRET;
    env.RAZORPAY_WEBHOOK_SECRET = 'real-secret';
    const res = await request(app).post('/api/payments/webhook/razorpay').set('Content-Type', 'application/json').set('X-Razorpay-Signature', 'bad').send('{}');
    env.RAZORPAY_WEBHOOK_SECRET = before;
    expect(res.status).toBe(400);
  });

  it('refuses every webhook while its secret is unset', async () => {
    const before = env.STRIPE_WEBHOOK_SECRET;
    env.STRIPE_WEBHOOK_SECRET = '';
    const res = await request(app).post('/api/payments/webhook/stripe').set('Content-Type', 'application/json').set('Stripe-Signature', 't=1,v1=x').send('{}');
    env.STRIPE_WEBHOOK_SECRET = before;
    expect(res.status).toBe(503);
  });
});

describe('account access', () => {
  it("hides another trader's account", async () => {
    const { user: owner } = await tokenFor('trader');
    const { token } = await tokenFor('trader');
    const account = await TradingAccount.create({
      userId: owner._id, accountNumber: `R-${seq}`, tradingLogin: `r-${seq}`, tradingPasswordHash: 'x', accountKind: 'two_step',
      challengeType: 'two_step', ruleSetKey: 'standard', ruleSet: buildRuleSet('standard', 'two_step'), accountSize: 1000, initialBalance: 1000,
      balance: 1000, equity: 1000, highestEquity: 1000, dayStartEquity: 1000, dayStartDate: '2026-11-02', phaseStartBalance: 1000,
    });
    const res = await request(app).get(`/api/accounts/${account._id}`).set('Authorization', `Bearer ${token}`);
    expect([403, 404]).toContain(res.status);
  });
});

describe('session lifetime', () => {
  async function sessionStarted(ageMs: number) {
    const { user } = await tokenFor('trader');
    const refreshToken = jwt.sign({ sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 }, env.JWT_REFRESH_SECRET);
    await DeviceSession.create({
      userId: user._id, ip: '1.1.1.1', deviceFingerprint: 'fp', expiresAt: new Date(Date.now() + 86_400_000),
      refreshTokenHash: crypto.createHash('sha256').update(refreshToken).digest('hex'), sessionStartedAt: new Date(Date.now() - ageMs),
    });
    return refreshToken;
  }
  const device = { ip: '1.1.1.1', deviceFingerprint: 'fp' } as never;

  it('stops refreshing after the absolute limit', async () => {
    const token = await sessionStarted(91 * 86_400_000);
    await expect(AuthService.refresh(token, device)).rejects.toThrow(/log in again/);
  });

  it('keeps the original start time across a refresh', async () => {
    const token = await sessionStarted(10 * 86_400_000);
    const { refreshToken } = await AuthService.refresh(token, device);
    const next = await DeviceSession.findOne({ refreshTokenHash: crypto.createHash('sha256').update(refreshToken).digest('hex') });
    expect(Date.now() - next!.sessionStartedAt!.getTime()).toBeGreaterThan(9 * 86_400_000);
  });
});

describe('referral rewards', () => {
  async function seedReferral() {
    const { user: referrer } = await tokenFor('trader');
    const { user: referred } = await tokenFor('trader');
    const referral = await Referral.create({ referrerId: referrer._id, referredUserId: referred._id, status: 'qualified', rewardAmount: 10 });
    return { referrer, referred, referral };
  }
  const sale = (userId: unknown, status: string) =>
    Payment.create({ userId, provider: 'razorpay', idempotencyKey: `s${++seq}`, purpose: 'challenge_purchase', amount: 100, currency: 'USD', status, invoiceNumber: `S${seq}` });

  it('refuses a reward whose sale was refunded', async () => {
    const { referred, referral } = await seedReferral();
    await sale(referred._id, 'refunded');
    await expect(ReferralService.markPaid(String(referral._id), ID)).rejects.toThrow(/refunded or disputed/);
  });

  it('refuses staff paying themselves', async () => {
    const { referrer, referred, referral } = await seedReferral();
    await sale(referred._id, 'succeeded');
    await expect(ReferralService.markPaid(String(referral._id), String(referrer._id))).rejects.toThrow(/their own/);
  });

  it('pays a reward whose sale stands', async () => {
    const { referred, referral } = await seedReferral();
    await sale(referred._id, 'succeeded');
    expect((await ReferralService.markPaid(String(referral._id), ID))?.status).toBe('paid');
  });
});

describe('super admins', () => {
  it('can only be suspended by a super admin', async () => {
    const { user: target } = await tokenFor('super_admin');
    await expect(FraudEngineService.suspendUser(String(target._id), ID, 'x', 'admin')).rejects.toThrow(/super admin/);
    expect((await User.findById(target._id))?.status).toBe('active');
  });
});
