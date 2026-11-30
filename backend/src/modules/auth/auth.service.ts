import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { User, IUser } from '../../models/User';
import { DeviceSession } from '../../models/DeviceSession';
import { AppError } from '../../common/errors/AppError';
import { env } from '../../config/env';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from './jwt.util';
import { AuditService } from '../audit/audit.service';
import { FraudEngineService } from '../fraud-engine/fraudEngine.service';
import { TwoFactorService } from './twoFactor.service';
import { ReferralService } from '../referrals/referral.service';
import { EmailService } from '../notifications/email.service';
import { NotificationService } from '../notifications/notification.service';
import { renderPasswordResetEmail } from '../notifications/templates/passwordReset.template';
import { renderUserSecurityEmail, renderEmailVerificationEmail } from '../notifications/templates/userSecurity.template';
import { logger } from '../../config/logger';
import { ApiKeyService } from '../api-keys/apiKey.service';

const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Login for a non-existent email previously returned in a few ms (no bcrypt
// ever ran), while a real, active account's wrong-password attempt took the
// full ~100-300ms bcrypt.compare does at the configured cost - a timing
// side-channel that lets an attacker tell "registered email" from "not
// registered" without ever seeing a different response body. Comparing
// against this fixed dummy hash on the not-found path keeps that branch's
// cost in the same ballpark as a real one. Computed once, lazily, at the
// configured cost so it stays in step with BCRYPT_SALT_ROUNDS.
let dummyHash: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHash) dummyHash = bcrypt.hash('correct horse battery staple', env.BCRYPT_SALT_ROUNDS);
  return dummyHash;
}

export interface DeviceContext {
  ip: string;
  deviceFingerprint: string;
  userAgent?: string;
}

async function issueTokenPair(user: IUser, device: DeviceContext, sessionStartedAt: Date = new Date()) {
  const payload = { sub: String(user._id), role: user.role, email: user.email, tokenVersion: user.tokenVersion };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  await DeviceSession.create({
    userId: user._id,
    deviceFingerprint: device.deviceFingerprint,
    refreshTokenHash: hashRefreshToken(refreshToken),
    userAgent: device.userAgent,
    ip: device.ip,
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    sessionStartedAt,
  });

  return { accessToken, refreshToken };
}

/** Refreshing rolls the 30-day token forward, so without a cap a stolen token could be kept alive indefinitely. */
const MAX_SESSION_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

/** Long enough for a second tab racing the same refresh, or a retried request, not to read as theft. */
const REFRESH_REUSE_GRACE_MS = 60 * 1000;

/**
 * A used refresh token turning up again later means two parties hold it, and
 * there's no telling which is the real user, so every session ends.
 */
async function revokeAllIfTokenReplayed(userId: string, tokenHash: string): Promise<void> {
  const used = await DeviceSession.findOne({ userId, refreshTokenHash: tokenHash, isRevoked: true }).select('lastUsedAt');
  if (!used?.lastUsedAt || Date.now() - used.lastUsedAt.getTime() < REFRESH_REUSE_GRACE_MS) return;

  await DeviceSession.updateMany({ userId }, { isRevoked: true });
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
  await AuditService.log({ actorId: userId, action: 'auth.refresh_token_replayed', targetType: 'User', targetId: userId });
}

const EMAIL_VERIFICATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function sendVerificationEmail(user: IUser): Promise<void> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  await User.updateOne(
    { _id: user._id },
    { $set: { emailVerificationTokenHash: hashResetToken(rawToken), emailVerificationExpiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS) } },
  );
  await EmailService.send({
    to: user.email,
    subject: 'Verify your FundedNest email',
    html: renderEmailVerificationEmail({ traderName: user.fullName?.split(' ')[0], link: `${env.CLIENT_URL}/verify-email?token=${rawToken}` }),
  });
}

export const AuthService = {
  async register(
    input: { fullName: string; email: string; password: string; mobile?: string; country?: string; referralCode?: string },
    device: DeviceContext,
  ) {
    const existing = await User.findOne({ email: input.email.toLowerCase() });
    if (existing) throw AppError.conflict('An account with this email already exists');

    const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_SALT_ROUNDS);
    const referrer = input.referralCode ? await ReferralService.findReferrerByCode(input.referralCode) : null;

    const user = await User.create({
      fullName: input.fullName,
      email: input.email.toLowerCase(),
      passwordHash,
      mobile: input.mobile,
      country: input.country,
      role: 'trader',
      referredBy: referrer?._id,
    });

    if (referrer) await ReferralService.recordSignup(String(user._id), String(referrer._id));

    await FraudEngineService.recordIpLogin(String(user._id), device.ip, 'register');
    await AuditService.log({
      actorId: String(user._id),
      action: 'auth.register',
      targetType: 'User',
      targetId: String(user._id),
      ip: device.ip,
      deviceFingerprint: device.deviceFingerprint,
    });

    await NotificationService.create({
      userId: String(user._id),
      audience: 'trader',
      category: 'system',
      title: 'Welcome to FundedNest',
      message: 'Your account is ready. Purchase a challenge to get started.',
      link: '/dashboard',
    });
    // Fire-and-forget, matching requestPasswordReset below - a slow SMTP
    // provider must never delay the registration response itself.
    EmailService.send({
      to: user.email,
      subject: 'Welcome to FundedNest',
      html: renderUserSecurityEmail('welcome', { traderName: user.fullName?.split(' ')[0] }),
    }).catch((err) => logger.error({ err, userId: String(user._id) }, 'Failed to send welcome email'));
    sendVerificationEmail(user).catch((err) => logger.error({ err, userId: String(user._id) }, 'Failed to send verification email'));

    const tokens = await issueTokenPair(user, device);
    return { user, ...tokens };
  },

  async login(email: string, password: string, device: DeviceContext) {
    const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');

    // Password is checked before status is ever revealed, and always
    // against *some* bcrypt hash (real or dummy) regardless of whether the
    // user exists - both "no such account" and "wrong password" return the
    // identical generic message in near-identical time, and "this account
    // is suspended" is only ever disclosed to someone who has already
    // proven they know the correct password, not to an anonymous prober.
    const valid = await bcrypt.compare(password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || !valid) throw AppError.unauthorized('Invalid email or password');

    if (user.status !== 'active') {
      throw AppError.forbidden(`Account is ${user.status}. Contact support.`);
    }

    if (user.twoFactorEnabled) {
      await AuditService.log({
        actorId: String(user._id),
        action: 'auth.password_verified_awaiting_2fa',
        targetType: 'User',
        targetId: String(user._id),
        ip: device.ip,
        deviceFingerprint: device.deviceFingerprint,
      });
      return { requiresTwoFactor: true as const, challengeToken: TwoFactorService.issueChallengeToken(String(user._id)) };
    }

    // A targeted $set, not user.save() - avoids a full-document Mongoose
    // re-validation on every login (a stale/legacy field on an older
    // account would 500 the entire login rather than just this one field).
    const now = new Date();
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: now, lastLoginIp: device.ip } });
    user.lastLoginAt = now;
    user.lastLoginIp = device.ip;

    await FraudEngineService.recordIpLogin(String(user._id), device.ip, 'login');
    await AuditService.log({
      actorId: String(user._id),
      action: 'auth.login',
      targetType: 'User',
      targetId: String(user._id),
      ip: device.ip,
      deviceFingerprint: device.deviceFingerprint,
    });

    void FraudEngineService.evaluateUser(String(user._id));

    const tokens = await issueTokenPair(user, device);
    return { requiresTwoFactor: false as const, user, ...tokens };
  },

  async completeTwoFactorLogin(challengeToken: string, code: string, device: DeviceContext) {
    const userId = TwoFactorService.verifyChallengeToken(challengeToken);
    const user = await User.findById(userId).select('+twoFactorSecret +twoFactorBackupCodes');
    if (!user) throw AppError.notFound('User not found');
    if (!user.twoFactorEnabled) throw AppError.badRequest('Two-factor authentication is not enabled on this account');

    const valid = await TwoFactorService.verifyCodeOrBackup(user, code);
    if (!valid) throw AppError.unauthorized('Invalid two-factor code');

    // See the identical comment in login() - a targeted $set instead of
    // user.save() to avoid a full-document re-validation on every login.
    const now = new Date();
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: now, lastLoginIp: device.ip } });
    user.lastLoginAt = now;
    user.lastLoginIp = device.ip;

    await FraudEngineService.recordIpLogin(String(user._id), device.ip, 'login');
    await AuditService.log({
      actorId: String(user._id),
      action: 'auth.login_2fa_completed',
      targetType: 'User',
      targetId: String(user._id),
      ip: device.ip,
      deviceFingerprint: device.deviceFingerprint,
    });

    void FraudEngineService.evaluateUser(String(user._id));

    const tokens = await issueTokenPair(user, device);
    return { user, ...tokens };
  },

  async refresh(refreshToken: string, device: DeviceContext) {
    let payload;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw AppError.unauthorized('Invalid or expired refresh token');
    }

    const tokenHash = hashRefreshToken(refreshToken);
    // Atomic find-and-revoke, not findOne + save: a refresh token is
    // single-use, but a plain read-then-write here let two concurrent
    // refresh calls presenting the *same* token (a restored tab replaying a
    // queued request, an SPA firing parallel 401 retries) both read
    // isRevoked:false before either wrote true, and both then issue a
    // fresh, independently-valid token pair from one token - forking one
    // session into two. Only one concurrent caller can match this filter;
    // the other gets null back and correctly sees it as already revoked.
    const session = await DeviceSession.findOneAndUpdate(
      { userId: payload.sub, refreshTokenHash: tokenHash, isRevoked: false },
      { $set: { isRevoked: true, lastUsedAt: new Date() } },
    );
    if (!session) {
      await revokeAllIfTokenReplayed(payload.sub, tokenHash);
      throw AppError.unauthorized('Refresh token has been revoked');
    }

    const user = await User.findById(payload.sub);
    if (!user || user.tokenVersion !== payload.tokenVersion) {
      throw AppError.unauthorized('Session no longer valid');
    }

    const sessionStartedAt = session.sessionStartedAt ?? session.createdAt;
    if (Date.now() - sessionStartedAt.getTime() > MAX_SESSION_LIFETIME_MS) {
      throw AppError.unauthorized('Session has expired, please log in again');
    }

    const tokens = await issueTokenPair(user, device, sessionStartedAt);
    return { user, ...tokens };
  },

  async logout(userId: string, refreshToken: string) {
    const tokenHash = hashRefreshToken(refreshToken);
    await DeviceSession.findOneAndUpdate({ userId, refreshTokenHash: tokenHash }, { isRevoked: true });
  },

  async logoutAllDevices(userId: string) {
    await DeviceSession.updateMany({ userId }, { isRevoked: true });
    await User.findByIdAndUpdate(userId, { $inc: { tokenVersion: 1 } });
    await ApiKeyService.revokeAllForUser(userId, 'signed out of all devices');
  },

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await User.findById(userId).select('+passwordHash');
    if (!user) throw AppError.notFound('User not found');

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) throw AppError.unauthorized('Current password is incorrect');

    user.passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_SALT_ROUNDS);
    user.mustResetPassword = false;
    user.tokenVersion += 1;
    await user.save();

    await ApiKeyService.revokeAllForUser(userId, 'password changed');

    await AuditService.log({ actorId: userId, action: 'auth.password_changed', targetType: 'User', targetId: userId });

    await NotificationService.create({
      userId,
      audience: 'trader',
      category: 'system',
      title: 'Password changed',
      message: 'Your FundedNest password was just changed.',
    });
    EmailService.send({
      to: user.email,
      subject: 'Your FundedNest password was changed',
      html: renderUserSecurityEmail('password_changed', { traderName: user.fullName?.split(' ')[0] }),
    }).catch((err) => logger.error({ err, userId }, 'Failed to send password-changed email'));
  },

  /** Used for admin-provisioned accounts: the trader must set a fresh password before continuing. */
  async forcedPasswordReset(userId: string, newPassword: string) {
    const user = await User.findById(userId);
    if (!user) throw AppError.notFound('User not found');
    if (!user.mustResetPassword) throw AppError.badRequest('Password reset is not required for this account');

    user.passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_SALT_ROUNDS);
    // Their first password was emailed to them, so using it proves the address.
    user.isEmailVerified = true;
    user.mustResetPassword = false;
    user.tokenVersion += 1;
    await user.save();

    await AuditService.log({ actorId: userId, action: 'auth.forced_password_reset', targetType: 'User', targetId: userId });
    return user;
  },

  /**
   * Self-service "forgot password" request. Always resolves the same way
   * regardless of whether the email exists - a differing response (or
   * response time driven by the email send) would let an attacker enumerate
   * registered emails. The email send itself is fire-and-forget so a slow
   * SMTP provider can't be used to distinguish "found" from "not found" via
   * timing either.
   */
  async requestPasswordReset(email: string): Promise<void> {
    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) return;

    const rawToken = crypto.randomBytes(32).toString('hex');
    user.passwordResetTokenHash = hashResetToken(rawToken);
    user.passwordResetTokenExpiresAt = new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_MS);
    await user.save();

    const resetLink = `${env.CLIENT_URL}/reset-password?token=${rawToken}`;
    EmailService.send({
      to: user.email,
      subject: 'Reset your FundedNest password',
      html: renderPasswordResetEmail({ resetLink, expiresInMinutes: PASSWORD_RESET_TOKEN_TTL_MS / 60_000 }),
    }).catch((err) => logger.error({ err, userId: String(user._id) }, 'Failed to send password reset email'));

    await AuditService.log({ actorId: String(user._id), action: 'auth.password_reset_requested', targetType: 'User', targetId: String(user._id) });
  },

  async resendEmailVerification(userId: string): Promise<void> {
    const user = await User.findById(userId);
    if (!user) throw AppError.notFound('User not found');
    if (user.isEmailVerified) return;
    await sendVerificationEmail(user);
  },

  /** No login needed: the link may be opened on a different device, and holding the token is the proof. */
  async verifyEmail(token: string): Promise<void> {
    const verified = await User.findOneAndUpdate(
      { emailVerificationTokenHash: hashResetToken(token), emailVerificationExpiresAt: { $gt: new Date() } },
      { $set: { isEmailVerified: true }, $unset: { emailVerificationTokenHash: '', emailVerificationExpiresAt: '' } },
    );
    if (!verified) throw AppError.badRequest('This verification link is invalid or has expired. Request a new one.');
    await AuditService.log({ actorId: String(verified._id), action: 'auth.email_verified', targetType: 'User', targetId: String(verified._id) });
  },

  /** Consumes a reset token issued by requestPasswordReset and sets a new password. */
  async resetPassword(token: string, newPassword: string): Promise<void> {
    const tokenHash = hashResetToken(token);
    const user = await User.findOne({ passwordResetTokenHash: tokenHash }).select('+passwordResetTokenHash +passwordResetTokenExpiresAt');
    if (!user || !user.passwordResetTokenExpiresAt || user.passwordResetTokenExpiresAt.getTime() < Date.now()) {
      throw AppError.badRequest('This reset link is invalid or has expired. Request a new one.');
    }

    user.passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_SALT_ROUNDS);
    user.passwordResetTokenHash = undefined;
    user.passwordResetTokenExpiresAt = undefined;
    // The reset link reached this inbox, which proves the same thing.
    user.isEmailVerified = true;
    user.mustResetPassword = false;
    user.tokenVersion += 1;
    await user.save();

    // A password reset means the account may have been compromised - kill
    // every existing session rather than just the one completing the reset.
    await DeviceSession.updateMany({ userId: user._id }, { isRevoked: true });
    await ApiKeyService.revokeAllForUser(String(user._id), 'password reset');

    await AuditService.log({ actorId: String(user._id), action: 'auth.password_reset_completed', targetType: 'User', targetId: String(user._id) });

    await NotificationService.create({
      userId: String(user._id),
      audience: 'trader',
      category: 'system',
      title: 'Password reset',
      message: 'Your FundedNest password was just reset. All devices have been signed out.',
    });
    EmailService.send({
      to: user.email,
      subject: 'Your FundedNest password was reset',
      html: renderUserSecurityEmail('password_reset_completed', { traderName: user.fullName?.split(' ')[0] }),
    }).catch((err) => logger.error({ err, userId: String(user._id) }, 'Failed to send password-reset-completed email'));
  },
};
