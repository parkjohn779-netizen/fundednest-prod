import crypto from 'crypto';
import { ApiKey } from '../../models/ApiKey';
import { AppError } from '../../common/errors/AppError';
import { generateApiKey } from '../../common/utils/generators';
import { assertSafeWebhookUrl } from '../../common/utils/webhookUrl.util';
import { AuthPayload } from '../../common/types/express';
import { NotificationService } from '../notifications/notification.service';

function hashKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

export const ApiKeyService = {
  /** Returns the plaintext key exactly once - only keyHash/keyPrefix are ever persisted. */
  async create(userId: string, label: string) {
    const plainKey = generateApiKey();
    const apiKey = await ApiKey.create({
      userId,
      label,
      keyHash: hashKey(plainKey),
      keyPrefix: plainKey.slice(0, 10),
    });

    // A key outlives the session that made it, so the owner must hear about it.
    await NotificationService.create({
      userId,
      audience: 'trader',
      category: 'system',
      title: 'New API key created',
      message: `API key "${label}" was created on your account. If this wasn't you, revoke it and change your password.`,
      link: '/dashboard/api-keys',
    });

    return { id: apiKey._id, label: apiKey.label, key: plainKey, keyPrefix: apiKey.keyPrefix, createdAt: apiKey.createdAt };
  },

  async listForUser(userId: string) {
    return ApiKey.find({ userId }).select('-keyHash').sort({ createdAt: -1 });
  },

  /** An API key has no expiry, so anything that says "the account may be compromised" has to end keys too, or a thief keeps access through one. */
  async revokeAllForUser(userId: string, reason: string) {
    const revoked = await ApiKey.updateMany({ userId, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
    if (revoked.modifiedCount === 0) return;
    await NotificationService.create({
      userId,
      audience: 'trader',
      category: 'system',
      title: 'API keys revoked',
      message: `Your API keys were revoked because of a security change (${reason}). Create new ones to keep trading by API.`,
      link: '/dashboard/api-keys',
    });
  },

  async revoke(id: string, userId: string) {
    const apiKey = await ApiKey.findOne({ _id: id, userId });
    if (!apiKey) throw AppError.notFound('API key not found');
    apiKey.revokedAt = new Date();
    await apiKey.save();
    return { id: apiKey._id, label: apiKey.label, keyPrefix: apiKey.keyPrefix, revokedAt: apiKey.revokedAt };
  },

  /**
   * Configures (or clears, with `webhookUrl: null`) push delivery of
   * trade:update events to this key's owner. The signing secret is
   * generated once and kept stable across URL updates so a receiver
   * doesn't need to re-verify against a moving target - only clearing the
   * webhook drops it, and setting a new one later mints a fresh secret.
   */
  async setWebhook(id: string, userId: string, webhookUrl: string | null) {
    const apiKey = await ApiKey.findOne({ _id: id, userId }).select('+webhookSecret');
    if (!apiKey) throw AppError.notFound('API key not found');

    if (webhookUrl === null) {
      apiKey.webhookUrl = undefined;
      apiKey.webhookSecret = undefined;
    } else {
      try {
        await assertSafeWebhookUrl(webhookUrl);
      } catch (err) {
        throw AppError.badRequest(err instanceof Error ? err.message : 'Invalid webhook URL');
      }
      apiKey.webhookUrl = webhookUrl;
      if (!apiKey.webhookSecret) apiKey.webhookSecret = crypto.randomBytes(32).toString('hex');
    }
    await apiKey.save();

    return { id: apiKey._id, webhookUrl: apiKey.webhookUrl, webhookSecret: apiKey.webhookSecret };
  },

  /**
   * Used by the requireAuthOrApiKey middleware on every API-key-authenticated
   * request. Unlike a JWT access token, an API key has no expiry at all - it
   * previously kept authenticating as whatever role/tokenVersion the user
   * happened to have at lookup time with no status check, so suspending a
   * user (fraud-engine's suspendUser) had literally no effect on a key they
   * created before suspension: it just kept working forever.
   */
  async verify(plainKey: string): Promise<AuthPayload | null> {
    const apiKey = await ApiKey.findOne({ keyHash: hashKey(plainKey), revokedAt: { $exists: false } }).populate<{
      userId: { _id: string; role: string; email: string; tokenVersion: number; status: string };
    }>('userId', 'role email tokenVersion status');
    if (!apiKey || !apiKey.userId) return null;

    const user = apiKey.userId;
    if (user.status !== 'active') return null;

    apiKey.lastUsedAt = new Date();
    await apiKey.save();

    return { sub: String(user._id), role: user.role as AuthPayload['role'], email: user.email, tokenVersion: user.tokenVersion };
  },
};
