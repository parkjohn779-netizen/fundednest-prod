import { describe, expect, it, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Payout } from '../../src/models/Payout';
import { Referral } from '../../src/models/Referral';
import { Notification } from '../../src/models/Notification';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { AuthService } from '../../src/modules/auth/auth.service';
import { TwoFactorService } from '../../src/modules/auth/twoFactor.service';
import { AccountsService } from '../../src/modules/accounts/accounts.service';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { ReferralService } from '../../src/modules/referrals/referral.service';
import { EmailService } from '../../src/modules/notifications/email.service';
import { AuthPayload } from '../../src/common/types/express';
import bcrypt from 'bcryptjs';

async function seedUser(overrides: Record<string, unknown> = {}) {
  return User.create({
    fullName: 'Gap Trader',
    email: `gap-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
    isEmailVerified: true, kycStatus: 'approved',
    ...overrides,
  });
}

async function seedFundedAccount(userId: unknown, overrides: Record<string, unknown> = {}) {
  return TradingAccount.create({
    userId,
    accountNumber: `FN-GAP-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `gap-login-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: { ...buildRuleSet('standard', 'two_step'), minTradingDays: 0 },
    accountSize: 10000,
    initialBalance: 10000,
    balance: 10800,
    equity: 10800,
    highestEquity: 10800,
    dayStartEquity: 10800,
    dayStartDate: new Date().toISOString().slice(0, 10),
    phaseStartBalance: 10000,
    phase: 'funded',
    status: 'active',
    payoutEligible: true,
    profitSplit: 80,
    ...overrides,
  });
}

describe('Email/notification gap-filling', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('signup sends a welcome notification and email', async () => {
    const sendSpy = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);

    const result = await AuthService.register(
      { fullName: 'New Trader', email: `newtrader-${Date.now()}@example.com`, password: 'CorrectHorse123!' },
      { ip: '1.1.1.1', deviceFingerprint: 'fp', userAgent: 'UA' },
    );

    const notification = await Notification.findOne({ userId: result.user._id, category: 'system', title: 'Welcome to FundedNest' });
    expect(notification).not.toBeNull();

    // Fire-and-forget email - the call itself is synchronous even though sending isn't.
    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: result.user.email, subject: 'Welcome to FundedNest' }));
  });

  it('changing password sends a confirmation notification and email', async () => {
    const passwordHash = await bcrypt.hash('OldPassword123!', 4);
    const user = await seedUser({ passwordHash });
    const sendSpy = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);

    await AuthService.changePassword(String(user._id), 'OldPassword123!', 'NewPassword456!');

    const notification = await Notification.findOne({ userId: user._id, title: 'Password changed' });
    expect(notification).not.toBeNull();
    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: user.email, subject: "Your FundedNest password was changed" }));
  });

  it('completing a two-factor setup sends a confirmation notification and email', async () => {
    const user = await seedUser();
    const sendSpy = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);
    const { secret } = await TwoFactorService.beginSetup(String(user._id));

    const { TOTP, NobleCryptoPlugin, ScureBase32Plugin } = await import('otplib');
    const totp = new TOTP({ issuer: 'FundedNest', crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });
    const code = await totp.generate({ secret });

    await TwoFactorService.confirmSetup(String(user._id), code);

    const notification = await Notification.findOne({ userId: user._id, title: 'Two-factor authentication enabled' });
    expect(notification).not.toBeNull();
    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: user.email }));
  });

  it('purchasing a reset sends a confirmation notification and email', async () => {
    const user = await seedUser();
    const account = await seedFundedAccount(user._id, { phase: 'phase_1', status: 'breached', resetAllowed: true, breachedAt: new Date(), breachReason: 'daily_loss_breach' });
    const sendSpy = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);

    await AccountsService.applyResetPurchase(String(account._id));

    const notification = await Notification.findOne({ userId: user._id, title: 'Account reset' });
    expect(notification).not.toBeNull();
    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: user.email }));
  });

  it('purchasing loss protection sends a confirmation notification and email', async () => {
    const user = await seedUser();
    const account = await seedFundedAccount(user._id);
    const sendSpy = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);

    await AccountsService.applyLossProtection(String(account._id));

    const notification = await Notification.findOne({ userId: user._id, title: 'Loss protection added' });
    expect(notification).not.toBeNull();
    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: user.email }));
  });

  it('purchasing fast track sends a confirmation notification and email', async () => {
    const user = await seedUser();
    const account = await seedFundedAccount(user._id, { phase: 'phase_1' });
    const sendSpy = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);

    await AccountsService.applyFastTrack(String(account._id));

    const notification = await Notification.findOne({ userId: user._id, title: 'Fast track added' });
    expect(notification).not.toBeNull();
    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: user.email }));
  });

  it('closing an account now sends an email (previously notification-only)', async () => {
    const user = await seedUser();
    const account = await seedFundedAccount(user._id);
    const sendSpy = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);

    await AccountsService.setAccountLifecycleStatus(String(account._id), 'closed', undefined, 'account closure requested');

    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: user.email, subject: expect.stringContaining('closed') }));
  });

  it('requesting a payout notifies and emails the trader themselves, not just admins', async () => {
    const user = await seedUser();
    const account = await seedFundedAccount(user._id, { balance: 10800, equity: 10800 });
    const auth: AuthPayload = { sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 };
    const sendSpy = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);

    await PayoutService.requestPayout(String(account._id), 200, 'bank_transfer', 'acct-123', auth);

    const traderNotification = await Notification.findOne({ userId: user._id, audience: 'trader', title: 'Payout request received' });
    expect(traderNotification).not.toBeNull();
    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: user.email, subject: expect.stringContaining('Payout update') }));
  });

  it('a qualified referral now emails the referrer (previously notification-only)', async () => {
    const referrer = await seedUser();
    const referred = await seedUser();
    await Referral.create({ referrerId: referrer._id, referredUserId: referred._id, status: 'pending', rewardAmount: 10 });
    const { Payment } = await import('../../src/models/Payment');
    await Payment.create({
      userId: referred._id,
      purpose: 'challenge_purchase',
      status: 'succeeded',
      provider: 'razorpay',
      amount: 59,
      currency: 'USD',
      idempotencyKey: `idem-${Date.now()}-${Math.random()}`,
      invoiceNumber: `INV-${Date.now()}-${Math.random()}`,
    });
    const sendSpy = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);

    await ReferralService.qualifyIfFirstPurchase(String(referred._id));

    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: referrer.email, subject: 'Referral reward earned' }));
  });

  it('marking a referral paid now notifies and emails the referrer (previously neither)', async () => {
    const referrer = await seedUser();
    const referred = await seedUser();
    const admin = await seedUser({ role: 'admin' });
    const referral = await Referral.create({ referrerId: referrer._id, referredUserId: referred._id, status: 'qualified', rewardAmount: 10, qualifiedAt: new Date() });
    const { Payment } = await import('../../src/models/Payment');
    await Payment.create({ userId: referred._id, provider: 'razorpay', idempotencyKey: 'sale-1', purpose: 'challenge_purchase', amount: 100, currency: 'USD', status: 'succeeded', invoiceNumber: 'SALE1' });
    const sendSpy = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);

    await ReferralService.markPaid(String(referral._id), String(admin._id));

    const notification = await Notification.findOne({ userId: referrer._id, title: 'Referral reward paid' });
    expect(notification).not.toBeNull();
    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: referrer.email, subject: 'Referral reward paid' }));
  });
});
