import { TOTP, NobleCryptoPlugin, ScureBase32Plugin } from 'otplib';
import QRCode from 'qrcode';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { User } from '../../models/User';
import { AppError } from '../../common/errors/AppError';
import { env } from '../../config/env';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { EmailService } from '../notifications/email.service';
import { renderUserSecurityEmail } from '../notifications/templates/userSecurity.template';
import { logger } from '../../config/logger';
import { encryptField, decryptField } from '../../common/utils/fieldCrypto';

const BACKUP_CODE_COUNT = 8;
const CHALLENGE_EXPIRES_IN = '5m';
const EPOCH_TOLERANCE_SECONDS = 30; // tolerate ~1 step of clock drift either side

const totp = new TOTP({
  issuer: 'FundedNest',
  crypto: new NobleCryptoPlugin(),
  base32: new ScureBase32Plugin(),
});

function generateBackupCodes(): string[] {
  return Array.from({ length: BACKUP_CODE_COUNT }, () => crypto.randomBytes(5).toString('hex').toUpperCase());
}

export interface TwoFactorChallengePayload {
  sub: string;
  purpose: 'two_factor_challenge';
}

export const TwoFactorService = {
  /** Step 1: generate (but do not yet activate) a TOTP secret and return an enrollment QR code. */
  async beginSetup(userId: string) {
    const user = await User.findById(userId);
    if (!user) throw AppError.notFound('User not found');
    if (user.twoFactorEnabled) throw AppError.badRequest('Two-factor authentication is already enabled');

    const secret = totp.generateSecret();
    user.twoFactorSecret = encryptField(secret);
    await user.save();

    const otpauthUrl = totp.toURI({ label: user.email, issuer: 'FundedNest', secret });
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl);

    return { secret, qrCodeDataUrl };
  },

  /** Step 2: trader enters a code from their authenticator app to prove the secret was captured correctly. */
  async confirmSetup(userId: string, token: string) {
    const user = await User.findById(userId).select('+twoFactorSecret');
    if (!user || !user.twoFactorSecret) throw AppError.badRequest('Two-factor setup was not started');

    const result = await totp.verify(token, { secret: decryptField(user.twoFactorSecret), epochTolerance: EPOCH_TOLERANCE_SECONDS });
    if (!result.valid) throw AppError.badRequest('Invalid verification code');

    const backupCodes = generateBackupCodes();
    const hashedCodes = await Promise.all(backupCodes.map((code) => bcrypt.hash(code, env.BCRYPT_SALT_ROUNDS)));

    user.twoFactorEnabled = true;
    user.twoFactorBackupCodes = hashedCodes;
    await user.save();

    await AuditService.log({ actorId: userId, action: 'auth.2fa_enabled', targetType: 'User', targetId: userId });

    await NotificationService.create({
      userId,
      audience: 'trader',
      category: 'system',
      title: 'Two-factor authentication enabled',
      message: 'Two-factor authentication is now required on every sign-in.',
    });
    EmailService.send({
      to: user.email,
      subject: 'Two-factor authentication enabled',
      html: renderUserSecurityEmail('two_factor_enabled', { traderName: user.fullName?.split(' ')[0] }),
    }).catch((err) => logger.error({ err, userId }, 'Failed to send 2FA-enabled email'));

    return { backupCodes };
  },

  async disable(userId: string, password: string, token: string) {
    const user = await User.findById(userId).select('+passwordHash +twoFactorSecret +twoFactorBackupCodes');
    if (!user) throw AppError.notFound('User not found');

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) throw AppError.unauthorized('Incorrect password');

    const codeValid = await TwoFactorService.verifyCodeOrBackup(user, token);
    if (!codeValid) throw AppError.badRequest('Invalid verification code');

    user.twoFactorEnabled = false;
    user.twoFactorSecret = undefined;
    user.twoFactorBackupCodes = [];
    await user.save();

    await AuditService.log({ actorId: userId, action: 'auth.2fa_disabled', targetType: 'User', targetId: userId });

    await NotificationService.create({
      userId,
      audience: 'trader',
      category: 'system',
      title: 'Two-factor authentication disabled',
      message: 'Two-factor authentication has been turned off for your account.',
    });
    EmailService.send({
      to: user.email,
      subject: 'Two-factor authentication disabled',
      html: renderUserSecurityEmail('two_factor_disabled', { traderName: user.fullName?.split(' ')[0] }),
    }).catch((err) => logger.error({ err, userId }, 'Failed to send 2FA-disabled email'));
  },

  /** Verifies a TOTP code, falling back to consuming a one-time backup code. */
  async verifyCodeOrBackup(
    user: { _id: unknown; twoFactorSecret?: string; twoFactorBackupCodes: string[]; save: () => Promise<unknown> },
    token: string,
  ): Promise<boolean> {
    if (user.twoFactorSecret) {
      const result = await totp.verify(token, { secret: decryptField(user.twoFactorSecret), epochTolerance: EPOCH_TOLERANCE_SECONDS });
      if (result.valid) {
        // One code, one use: without this a phished or shoulder-surfed code
        // can be replayed for as long as it stays valid. Atomic, so two
        // simultaneous submissions of the same code can't both pass.
        const claimed = await User.updateOne(
          { _id: user._id, $or: [{ twoFactorLastTimeStep: { $exists: false } }, { twoFactorLastTimeStep: { $lt: result.timeStep } }] },
          { $set: { twoFactorLastTimeStep: result.timeStep } },
        );
        return claimed.modifiedCount === 1;
      }
    }

    const normalized = token.trim().toUpperCase();
    for (let i = 0; i < user.twoFactorBackupCodes.length; i++) {
      if (await bcrypt.compare(normalized, user.twoFactorBackupCodes[i])) {
        user.twoFactorBackupCodes.splice(i, 1);
        await user.save();
        return true;
      }
    }

    return false;
  },

  issueChallengeToken(userId: string): string {
    return jwt.sign({ sub: userId, purpose: 'two_factor_challenge' } as TwoFactorChallengePayload, env.JWT_ACCESS_SECRET, {
      expiresIn: CHALLENGE_EXPIRES_IN,
    });
  },

  verifyChallengeToken(challengeToken: string): string {
    let payload: TwoFactorChallengePayload;
    try {
      payload = jwt.verify(challengeToken, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as TwoFactorChallengePayload;
    } catch {
      throw AppError.unauthorized('Two-factor challenge has expired, please log in again');
    }
    if (payload.purpose !== 'two_factor_challenge') throw AppError.unauthorized('Invalid challenge token');
    return payload.sub;
  },
};
