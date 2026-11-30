import { Queue, Worker } from 'bullmq';
import { redisConnectionOptions } from '../config/redis';
import { logger } from '../config/logger';
import { Position } from '../models/Position';
import { ExecutionService, SYSTEM_AUTH } from '../modules/trading/execution.service';

const QUEUE_NAME = 'pending-order-expiry';

export const pendingOrderExpiryQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOptions });

export async function schedulePendingOrderExpiry(): Promise<void> {
  await pendingOrderExpiryQueue.add(
    'expire',
    {},
    {
      repeat: { pattern: '*/15 * * * *', tz: 'UTC' }, // every 15 minutes - a trader-set expiry doesn't need tick-level precision
      jobId: 'pending-order-expiry-cron',
    },
  );
}

export function startPendingOrderExpiryWorker(): Worker {
  return new Worker(
    QUEUE_NAME,
    async () => {
      // Only pending orders where the trader explicitly set an expiry -
      // GTC (no expiresAt) orders are never touched by this job.
      const expired = await Position.find({ status: 'pending', expiresAt: { $lte: new Date() } })
        .select('_id')
        .lean();
      if (expired.length === 0) return;

      logger.info({ count: expired.length }, 'Expiring pending orders past their trader-set expiry');
      for (const order of expired) {
        try {
          await ExecutionService.cancelPendingOrder(String(order._id), SYSTEM_AUTH);
        } catch (err) {
          // Already filled/cancelled by something else in the meantime -
          // cancelPendingOrder's own CAS guard already handles that race
          // correctly by throwing; nothing further to do for this order.
          logger.debug({ err, positionId: String(order._id) }, 'Pending order expiry skipped - no longer pending');
        }
      }
    },
    { connection: redisConnectionOptions },
  );
}
