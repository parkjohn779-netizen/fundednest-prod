import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { TradingAccount } from '../../src/models/TradingAccount';
import { AuthService } from '../../src/modules/auth/auth.service';
import { EmailService } from '../../src/modules/notifications/email.service';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';

const device = { ip: '1.1.1.1', deviceFingerprint: 'fp' } as never;
const hash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
let seq = 0;

async function seedUser(overrides: Record<string, unknown> = {}) {
  seq += 1;
  return User.create({ fullName: 'Verify Test', email: `verify${seq}@example.com`, passwordHash: 'x', role: 'trader', ...overrides });
}

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

describe('email verification', () => {
  it('emails a link on registration, and the link verifies once', async () => {
    const send = vi.spyOn(EmailService, 'send').mockResolvedValue(undefined);
    await AuthService.register({ fullName: 'New Trader', email: 'new@example.com', password: 'Password123!' }, device);
    await vi.waitFor(() => expect(send.mock.calls.some(([m]) => m.subject.includes('Verify'))).toBe(true));

    const html = send.mock.calls.find(([m]) => m.subject.includes('Verify'))![0].html;
    const token = html.match(/verify-email\?token=([0-9a-f]+)/)![1];

    await AuthService.verifyEmail(token);
    expect((await User.findOne({ email: 'new@example.com' }))?.isEmailVerified).toBe(true);
    await expect(AuthService.verifyEmail(token)).rejects.toThrow(/invalid or has expired/);
    send.mockRestore();
  });

  it('refuses an expired link', async () => {
    const user = await seedUser({ emailVerificationTokenHash: hash('a'.repeat(64)), emailVerificationExpiresAt: new Date(Date.now() - 1000) });
    await expect(AuthService.verifyEmail('a'.repeat(64))).rejects.toThrow(/expired/);
    expect((await User.findById(user._id))?.isEmailVerified).toBe(false);
  });

  it('counts a completed password reset as proof', async () => {
    const user = await seedUser({ passwordResetTokenHash: hash('b'.repeat(64)), passwordResetTokenExpiresAt: new Date(Date.now() + 60_000) });
    await AuthService.resetPassword('b'.repeat(64), 'NewPassword123!');
    expect((await User.findById(user._id))?.isEmailVerified).toBe(true);
  });

  it('holds back a payout until the email is verified', async () => {
    const user = await seedUser();
    const account = await TradingAccount.create({
      userId: user._id, accountNumber: `V-${seq}`, tradingLogin: `v-${seq}`, tradingPasswordHash: 'x', accountKind: 'two_step', challengeType: 'two_step',
      ruleSetKey: 'standard', ruleSet: { ...buildRuleSet('standard', 'two_step'), minTradingDays: 0 }, accountSize: 100000, initialBalance: 100000,
      balance: 110000, equity: 110000, highestEquity: 110000, dayStartEquity: 110000, dayStartDate: '2026-11-02', phaseStartBalance: 100000,
      phaseStartedAt: new Date(), phase: 'funded', status: 'active', payoutEligible: true, profitSplit: 80,
    });
    const auth = { sub: String(user._id), role: 'trader' as const, email: user.email, tokenVersion: 0 };

    await expect(PayoutService.requestPayout(String(account._id), 1000, 'bank_transfer', 'ACC-1234', auth)).rejects.toThrow(/Verify your email/);
    await User.updateOne({ _id: user._id }, { isEmailVerified: true, kycStatus: 'approved' });
    await expect(PayoutService.requestPayout(String(account._id), 1000, 'bank_transfer', 'ACC-1234', auth)).resolves.toBeTruthy();
  });
});
