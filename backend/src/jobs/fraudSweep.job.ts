import { Queue, Worker } from 'bullmq';
import { redisConnectionOptions } from '../config/redis';
import { logger } from '../config/logger';
import { TradingAccount } from '../models/TradingAccount';
import { FraudEngineService } from '../modules/fraud-engine/fraudEngine.service';

const QUEUE_NAME = 'fraud-sweep';

export const fraudSweepQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOptions });

export async function scheduleFraudSweep(): Promise<void> {
  await fraudSweepQueue.add(
    'sweep',
    {},
    {
      repeat: { every: 15 * 60 * 1000 }, // every 15 minutes
      jobId: 'fraud-sweep-cron',
    },
  );
}

export function startFraudSweepWorker(): Worker {
  return new Worker(
    QUEUE_NAME,
    async () => {
      const activeAccounts = await TradingAccount.find({ status: 'active' }).select('userId').lean();
      const uniqueUserIds = Array.from(new Set(activeAccounts.map((a) => String(a.userId))));

      logger.info({ count: uniqueUserIds.length }, 'Running periodic fraud sweep');

      for (const userId of uniqueUserIds) {
        try {
          await FraudEngineService.evaluateUser(userId);
        } catch (err) {
          logger.error({ err, userId }, 'Fraud sweep evaluation failed for user');
        }
      }
    },
    { connection: redisConnectionOptions },
  );
}
