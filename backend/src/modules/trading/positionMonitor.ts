import { Position } from '../../models/Position';
import { TradingAccount } from '../../models/TradingAccount';
import { Quote } from '../market-data/types';
import { socketBus } from '../../sockets/socketBus';
import { ExecutionService, SYSTEM_AUTH } from './execution.service';
import { RuleEngineService } from '../rule-engine/ruleEngine.service';
import { getSymbolSpec } from '../market-data/symbols';
import { logger } from '../../config/logger';

function isPendingOrderTriggered(orderType: 'limit' | 'stop', side: 'buy' | 'sell', requestedPrice: number, quote: Quote): boolean {
  if (orderType === 'limit') {
    return side === 'buy' ? quote.ask <= requestedPrice : quote.bid >= requestedPrice;
  }
  // stop order
  return side === 'buy' ? quote.ask >= requestedPrice : quote.bid <= requestedPrice;
}

function isStopLossHit(side: 'buy' | 'sell', stopLoss: number, quote: Quote): boolean {
  return side === 'buy' ? quote.bid <= stopLoss : quote.ask >= stopLoss;
}

function isTakeProfitHit(side: 'buy' | 'sell', takeProfit: number, quote: Quote): boolean {
  return side === 'buy' ? quote.bid >= takeProfit : quote.ask <= takeProfit;
}

/**
 * Next stop-loss level for a trailing stop: always `trailingStopPips` behind
 * the current price on the trader's side, moving only in their favor. The
 * first tick after arming (or after a position opens with one set) plants
 * the initial stop at that distance even with no prior stopLoss - matching
 * how MT5-style trailing stops behave, not just "kicks in once in profit."
 */
function trailingStopCandidate(side: 'buy' | 'sell', trailingStopPips: number, pipSize: number, quote: Quote): number {
  const distance = trailingStopPips * pipSize;
  return side === 'buy' ? quote.bid - distance : quote.ask + distance;
}

/** One failed position or account must not abort the tick for every other one: that would skip their equity and rule checks too. */
async function settleEach(symbol: string, work: Promise<unknown>[]): Promise<void> {
  for (const result of await Promise.allSettled(work)) {
    if (result.status === 'rejected') logger.warn({ err: result.reason, symbol }, 'Position monitor step failed');
  }
}

let started = false;

/** Subscribes to the live quote stream to auto-fill pending orders and auto-close SL/TP hits. */
export function startPositionMonitor(): void {
  if (started) return;
  started = true;

  socketBus.on('quote:tick', async (quote: Quote) => {
    try {
      // Every position/account below is independent of every other one in
      // this same tick - parallelizing (instead of a sequential for...of)
      // shrinks the window during which this tick's async work is still
      // running when the *next* tick for the same symbol arrives. That
      // window is what let two overlapping ticks race the same pending
      // order in the first place (fillPendingOrder's own atomic
      // pending->open transition is the real fix for that race - this is
      // just narrowing the window it can occur in, and cutting real
      // per-tick latency as position count grows).
      const pendingOrders = await Position.find({ symbol: quote.symbol, status: 'pending', orderType: { $in: ['limit', 'stop'] } }).lean();
      await settleEach(
        quote.symbol,
        pendingOrders.map(async (order) => {
          if (order.requestedPrice && isPendingOrderTriggered(order.orderType as 'limit' | 'stop', order.side, order.requestedPrice, quote)) {
            await ExecutionService.fillPendingOrder(String(order._id));
          }
        }),
      );

      const openPositions = await Position.find({ symbol: quote.symbol, status: 'open' }).lean();
      const accountIdsToRefresh = new Set<string>();

      await settleEach(
        quote.symbol,
        openPositions.map(async (position) => {
          if (position.trailingStopPips) {
            const spec = getSymbolSpec(position.symbol);
            const candidate = trailingStopCandidate(position.side, position.trailingStopPips, spec.pipSize, quote);
            const improves = position.side === 'buy' ? position.stopLoss === undefined || candidate > position.stopLoss : position.stopLoss === undefined || candidate < position.stopLoss;
            if (improves) {
              await Position.updateOne({ _id: position._id, status: 'open' }, { $set: { stopLoss: candidate } });
              position.stopLoss = candidate; // reflect immediately so this same tick's hit-check below sees it
            }
          }

          if (position.stopLoss && isStopLossHit(position.side, position.stopLoss, quote)) {
            await ExecutionService.closePosition(String(position._id), 'sl', SYSTEM_AUTH);
            return;
          }
          if (position.takeProfit && isTakeProfitHit(position.side, position.takeProfit, quote)) {
            await ExecutionService.closePosition(String(position._id), 'tp', SYSTEM_AUTH);
            return;
          }
          accountIdsToRefresh.add(String(position.tradingAccountId));
        }),
      );

      // Refresh equity for accounts still holding a position in this symbol
      // (closes above already refresh equity as part of closePosition).
      await settleEach(
        quote.symbol,
        Array.from(accountIdsToRefresh).map(async (accountId) => {
          const account = await TradingAccount.findById(accountId);
          if (account && account.status === 'active') {
            await ExecutionService.recomputeEquity(account);
            await RuleEngineService.evaluateAccount(accountId);
          }
        }),
      );
    } catch (err) {
      logger.error({ err, symbol: quote.symbol }, 'Position monitor tick failed');
    }
  });
}
