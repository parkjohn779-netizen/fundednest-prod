import { Queue, Worker } from 'bullmq';
import { redisConnectionOptions } from '../config/redis';
import { logger } from '../config/logger';
import { Position } from '../models/Position';
import { TradingAccount } from '../models/TradingAccount';
import { RuleViolation } from '../models/RuleViolation';
import { getSymbolSpec } from '../modules/market-data/symbols';
import { isWeekendWindow, isWeekendHoldingViolation } from '../modules/rule-engine/weekendHolding.rules';

const QUEUE_NAME = 'weekend-holding-check';

export const weekendHoldingCheckQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOptions });

export async function scheduleWeekendHoldingCheck(): Promise<void> {
  await weekendHoldingCheckQueue.add(
    'check',
    {},
    {
      repeat: { pattern: '*/15 * * * *', tz: 'UTC' }, // every 15 minutes - flagging a violation a few minutes late is fine, this isn't a trading action
      jobId: 'weekend-holding-check-cron',
    },
  );
}

/**
 * isWeekendHoldingViolation only returns true when the moment being checked
 * itself falls inside the weekend window - it exists to be called
 * periodically *while the window is open* against every still-open
 * position, not at close time. execution.service.ts's closePosition
 * previously tried to check it there, but closing a position first
 * requires a fresh live quote, which the market-hours gate on the tick
 * path (marketData.service.ts) guarantees never exists during the weekend
 * window - so that check could never actually fire; by the time a trader
 * *can* close (quote available again), the window has already ended and
 * the check reads false regardless. This job is the real enforcement:
 * every 15 minutes, while the window is active, it flags any forex/metals
 * position that was opened before the window started and is still open.
 */
export function startWeekendHoldingCheckWorker(): Worker {
  return new Worker(
    QUEUE_NAME,
    async () => {
      const now = new Date();
      if (!isWeekendWindow(now)) return;

      const openPositions = await Position.find({ status: 'open' })
        .select('_id tradingAccountId userId symbol openedAt')
        .lean();
      if (openPositions.length === 0) return;

      let flagged = 0;
      for (const position of openPositions) {
        const category = getSymbolSpec(position.symbol).category;
        if (category === 'crypto') continue; // no weekend gap to violate
        if (!position.openedAt) continue; // shouldn't happen for a genuinely 'open' position, but the field is optional on the schema

        const account = await TradingAccount.findById(position.tradingAccountId).select('ruleSet.weekendHoldingAllowed').lean();
        if (!account || account.ruleSet.weekendHoldingAllowed) continue;
        if (!isWeekendHoldingViolation(position.openedAt, now, account.ruleSet.weekendHoldingAllowed)) continue;

        // A position can only ever live through one weekend while it stays
        // continuously open (closing it retires this _id for good - a
        // later reopen is a brand new position document), so one
        // already-recorded violation for this exact position is enough to
        // skip re-flagging it every 15 minutes for the rest of the window.
        const alreadyFlagged = await RuleViolation.exists({
          tradingAccountId: position.tradingAccountId,
          type: 'weekend_holding',
          'details.positionId': String(position._id),
        });
        if (alreadyFlagged) continue;

        await RuleViolation.create({
          tradingAccountId: position.tradingAccountId,
          userId: position.userId,
          type: 'weekend_holding',
          severity: 'warning',
          details: { positionId: String(position._id), openedAt: position.openedAt },
          triggeredAt: new Date(),
        });
        flagged += 1;
      }

      if (flagged > 0) logger.info({ flagged }, 'Flagged positions held open into the weekend window');
    },
    { connection: redisConnectionOptions },
  );
}
