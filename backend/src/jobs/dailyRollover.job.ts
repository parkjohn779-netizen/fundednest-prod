import { Queue, Worker } from 'bullmq';
import { redisConnectionOptions } from '../config/redis';
import { logger } from '../config/logger';
import { TradingAccount } from '../models/TradingAccount';
import { Position } from '../models/Position';
import { Trade } from '../models/Trade';
import { LedgerService } from '../modules/ledger/ledger.service';
import { RuleEngineService } from '../modules/rule-engine/ruleEngine.service';
import { getSymbolSpec } from '../modules/market-data/symbols';
import { marketDataService } from '../modules/market-data/marketData.service';
import { computeDailySwap } from '../modules/trading/swap.util';
import { getQuoteCurrencyToUsdRate } from '../modules/trading/quoteConversion';
import { dayKeyFromDate } from '../modules/rule-engine/tradingDays.rules';
import { ExecutionService } from '../modules/trading/execution.service';

const QUEUE_NAME = 'daily-rollover';

export const dailyRolloverQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOptions });

export async function scheduleDailyRollover(): Promise<void> {
  await dailyRolloverQueue.add(
    'rollover',
    {},
    {
      repeat: { pattern: '0 0 * * *', tz: 'UTC' }, // every day at 00:00 UTC (server day boundary) - explicit tz so this can't silently drift if the host/container ever sets TZ
      jobId: 'daily-rollover-cron',
    },
  );
}

/** Charges one day's overnight swap on every open position of an account - applied before the equity baseline rollover so the new day's baseline reflects the post-swap balance. Best-effort per position: a missing quote or conversion rate skips that position's charge for today rather than blocking every other position/account in the sweep. Idempotent per position per day - a BullMQ retry or double delivery must not charge the same day's swap twice. */
export async function applySwapForAccount(accountId: string, rolloverDate: Date): Promise<void> {
  const openPositions = await Position.find({ tradingAccountId: accountId, status: 'open' });
  let swapApplied = false;
  const dayStart = new Date(`${dayKeyFromDate(rolloverDate)}T00:00:00.000Z`);

  for (const position of openPositions) {
    if (!position.openPrice) continue;

    // Idempotency guard: one swap Trade per position per UTC day. Without
    // this, a job retry (worker crash mid-sweep, duplicate delivery)
    // re-charges every position it already processed.
    const alreadyCharged = await Trade.exists({ positionId: position._id, action: 'swap', createdAt: { $gte: dayStart } });
    if (alreadyCharged) continue;

    const spec = getSymbolSpec(position.symbol);
    const quote = marketDataService.getQuote(position.symbol);
    const referencePrice = quote ? (quote.bid + quote.ask) / 2 : position.openPrice;
    // Fresh-only rate, same contract as PnL settlement - swap is a real
    // balance-changing charge, so a stale/absent conversion rate skips the
    // charge for today (bounded, retryable tomorrow) rather than charging
    // a knowingly-wrong amount.
    const conversionRate = getQuoteCurrencyToUsdRate(position.symbol);
    if (conversionRate === null) {
      logger.warn({ accountId, symbol: position.symbol }, 'Skipping swap charge - no fresh conversion rate available');
      continue;
    }
    const swapAmount = computeDailySwap(spec, referencePrice, position.lotSize, rolloverDate, conversionRate);
    if (swapAmount === 0) continue;

    await Position.updateOne({ _id: position._id }, { $inc: { swap: swapAmount } });
    const account = await TradingAccount.findByIdAndUpdate(accountId, { $inc: { balance: swapAmount } }, { new: true });
    if (!account) continue;
    swapApplied = true;

    await Trade.create({
      tradingAccountId: account._id,
      userId: position.userId,
      positionId: position._id,
      symbol: position.symbol,
      side: position.side,
      action: 'swap',
      lotSize: position.lotSize,
      price: referencePrice,
      swap: swapAmount,
      balanceAfter: account.balance,
      equityAfter: account.equity,
    });

    await LedgerService.record({
      tradingAccountId: account._id,
      type: 'SWAP',
      amount: swapAmount,
      balanceAfter: account.balance,
      referenceType: 'Position',
      referenceId: String(position._id),
      description: `Overnight swap on ${position.symbol}`,
    });
  }

  // Every other balance-mutating path (placeOrder, closePosition,
  // fillPendingOrder) recomputes equity right after touching balance -
  // swap is no different, and skipping it here would leave `equity` (and
  // therefore drawdown/margin-call rule checks) reading a stale
  // pre-swap value until the next live tick happens to trigger a recompute.
  if (swapApplied) {
    const account = await TradingAccount.findById(accountId);
    if (account) await ExecutionService.recomputeEquity(account);
  }
}

/** Exported for tests and one-off admin runs; the worker below is a thin BullMQ wrapper around this. */
export async function runDailyRolloverSweep(rolloverDate: Date = new Date()): Promise<void> {
  const accounts = await TradingAccount.find({ status: 'active' }).select('_id').lean();
  logger.info({ count: accounts.length }, 'Running daily equity baseline rollover');

  for (const account of accounts) {
    // Per-account isolation (same pattern as fraudSweep.job.ts), and -
    // learned the hard way - per-STEP isolation inside each account too:
    // a single account's swap charge threw on a broken conversion pair
    // for 22 consecutive nights in production, and because one try/catch
    // wrapped both steps, that account's daily-loss baseline silently
    // froze at 2026-07-22 the whole time (caught by the reconciliation
    // worker's first-ever sweep). Swap is best-effort; the baseline
    // rollover must happen regardless.
    try {
      await applySwapForAccount(String(account._id), rolloverDate);
    } catch (err) {
      logger.error({ err, accountId: String(account._id) }, 'Swap charging failed for account - still rolling its daily baseline');
    }
    try {
      await RuleEngineService.rolloverDailyBaseline(String(account._id));
    } catch (err) {
      logger.error({ err, accountId: String(account._id) }, 'Daily baseline rollover failed for account - continuing with the rest of the sweep');
    }
  }
}

export function startDailyRolloverWorker(): Worker {
  return new Worker(QUEUE_NAME, async () => runDailyRolloverSweep(), { connection: redisConnectionOptions });
}
