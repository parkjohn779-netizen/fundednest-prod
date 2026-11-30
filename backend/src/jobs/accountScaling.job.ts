import { Queue, Worker } from 'bullmq';
import { redisConnectionOptions } from '../config/redis';
import { logger } from '../config/logger';
import { TradingAccount } from '../models/TradingAccount';
import { RuleEngineService } from '../modules/rule-engine/ruleEngine.service';

const QUEUE_NAME = 'account-scaling';

export const accountScalingQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOptions });

export async function scheduleAccountScaling(): Promise<void> {
  await accountScalingQueue.add(
    'scale',
    {},
    {
      repeat: { pattern: '0 1 * * *', tz: 'UTC' }, // once a day at 01:00 UTC - evaluateScaling itself gates on whether each account's own monthly cycle has actually elapsed, so a daily check just catches each account's boundary promptly without needing per-account scheduling
      jobId: 'account-scaling-cron',
    },
  );
}

export function startAccountScalingWorker(): Worker {
  return new Worker(
    QUEUE_NAME,
    async () => {
      const accounts = await TradingAccount.find({ phase: 'funded', status: 'active', scalingEnabled: true }).select('_id').lean();
      logger.info({ count: accounts.length }, 'Running monthly account scaling evaluation');

      for (const account of accounts) {
        try {
          await RuleEngineService.evaluateScaling(String(account._id));
        } catch (err) {
          logger.error({ err, accountId: String(account._id) }, 'Scaling evaluation failed for account - continuing with the rest');
        }
      }
    },
    { connection: redisConnectionOptions },
  );
}
