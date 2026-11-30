import { Queue, Worker } from 'bullmq';
import { redisConnectionOptions } from '../config/redis';
import { logger } from '../config/logger';
import { Position } from '../models/Position';
import { TradingAccount } from '../models/TradingAccount';
import { getSymbolSpec } from '../modules/market-data/symbols';
import { ExecutionService, SYSTEM_AUTH } from '../modules/trading/execution.service';
import { NotificationService } from '../modules/notifications/notification.service';

const QUEUE_NAME = 'weekend-close';

export const weekendCloseQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOptions });

/**
 * 20:45, 20:50 and 20:55 UTC on Fridays, before the 21:00 close. The later
 * runs catch anything the first couldn't close for want of a live quote.
 */
export async function scheduleWeekendClose(): Promise<void> {
  await weekendCloseQueue.add('close', {}, { repeat: { pattern: '45,50,55 20 * * 5', tz: 'UTC' }, jobId: 'weekend-close-cron' });
}

/**
 * Closes forex and metals positions on accounts whose rules forbid holding
 * over the weekend. That is the purchased rule; this enforces it instead of
 * only recording a warning. Crypto trades through the weekend and is left
 * alone. Exported for tests.
 */
export async function closeBeforeWeekend(): Promise<number> {
  const open = await Position.find({ status: 'open' }).select('_id tradingAccountId symbol').lean();
  const fxPositions = open.filter((p) => getSymbolSpec(p.symbol).category !== 'crypto');
  if (fxPositions.length === 0) return 0;

  const accountIds = [...new Set(fxPositions.map((p) => String(p.tradingAccountId)))];
  const restricted = await TradingAccount.find({ _id: { $in: accountIds }, 'ruleSet.weekendHoldingAllowed': false }).select('_id userId accountNumber').lean();
  const restrictedIds = new Map(restricted.map((a) => [String(a._id), a]));

  let closed = 0;
  const notified = new Set<string>();
  for (const position of fxPositions) {
    const account = restrictedIds.get(String(position.tradingAccountId));
    if (!account) continue;
    try {
      await ExecutionService.closePosition(String(position._id), 'weekend_close', SYSTEM_AUTH);
      closed += 1;
      if (!notified.has(String(account._id))) {
        notified.add(String(account._id));
        await NotificationService.create({
          userId: String(account.userId),
          audience: 'trader',
          category: 'system',
          title: 'Positions closed for the weekend',
          message: `Your forex and metals positions on ${account.accountNumber} were closed before the weekly market close, as your account rules require.`,
        });
      }
    } catch (err) {
      logger.warn({ err, positionId: String(position._id) }, 'Weekend close failed for a position - the next run retries it');
    }
  }
  logger.info({ closed }, 'Weekend close complete');
  return closed;
}

export function startWeekendCloseWorker(): Worker {
  return new Worker(QUEUE_NAME, () => closeBeforeWeekend(), { connection: redisConnectionOptions });
}
