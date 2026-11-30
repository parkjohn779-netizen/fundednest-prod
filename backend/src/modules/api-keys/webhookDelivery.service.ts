import crypto from 'crypto';
import { ApiKey } from '../../models/ApiKey';
import { TradingAccount } from '../../models/TradingAccount';
import { socketBus } from '../../sockets/socketBus';
import { logger } from '../../config/logger';
import { assertSafeWebhookUrl } from '../../common/utils/webhookUrl.util';

const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [1_000, 5_000, 15_000];
const DELIVERY_TIMEOUT_MS = 8_000;

function signPayload(secret: string, body: string): string {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function deliverWithRetry(url: string, secret: string, payload: unknown): Promise<void> {
  const body = JSON.stringify(payload);
  const signature = signPayload(secret, body);

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      // Checked on every send, not just on save: a hostname can be repointed
      // at an internal address afterwards.
      await assertSafeWebhookUrl(url);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FundedNest-Signature': signature },
        body,
        signal: controller.signal,
        // A redirect would skip the check above.
        redirect: 'manual',
      });
      clearTimeout(timeout);

      if (res.ok) return;
      logger.warn({ url, status: res.status, attempt }, 'Webhook delivery received a non-2xx response');
    } catch (err) {
      logger.warn({ err, url, attempt }, 'Webhook delivery attempt failed');
    }

    if (attempt < MAX_ATTEMPTS - 1) await sleep(RETRY_DELAYS_MS[attempt]);
  }

  logger.error({ url }, 'Webhook delivery failed after all retry attempts');
}

let started = false;

/**
 * Push-delivers every trade event to any API key configured with a webhook
 * URL - the differentiator being push, not just the pull-based order/history
 * endpoints most competitors' "API access" amounts to. Entirely
 * fire-and-forget: a slow or dead receiver must never add latency to, or
 * fail, the actual trade flow that triggered it.
 */
export function startWebhookDelivery(): void {
  if (started) return;
  started = true;

  socketBus.on('trade:update', (payload: { accountId: string; position: unknown }) => {
    void (async () => {
      try {
        const account = await TradingAccount.findById(payload.accountId).select('userId');
        if (!account) return;

        const apiKeys = await ApiKey.find({ userId: account.userId, webhookUrl: { $exists: true, $ne: null }, revokedAt: { $exists: false } })
          .select('+webhookSecret')
          .lean();

        for (const key of apiKeys) {
          if (!key.webhookUrl || !key.webhookSecret) continue;
          void deliverWithRetry(key.webhookUrl, key.webhookSecret, {
            event: 'trade:update',
            accountId: payload.accountId,
            position: payload.position,
          });
        }
      } catch (err) {
        logger.error({ err }, 'Webhook delivery dispatch failed');
      }
    })();
  });
}
