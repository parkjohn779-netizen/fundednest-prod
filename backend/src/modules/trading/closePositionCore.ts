import { Position, IPosition } from '../../models/Position';
import { TradingAccount } from '../../models/TradingAccount';
import { Trade } from '../../models/Trade';
import { LedgerService } from '../ledger/ledger.service';
import { getSymbolSpec } from '../market-data/symbols';
import { marketDataService } from '../market-data/marketData.service';
import { computePnl } from './pnl.util';
import { getQuoteCurrencyToUsdRate } from './quoteConversion';
import { computeCloseCommission } from './commission.util';
import { emitToSocketBus } from '../../sockets/socketBus';
import { logger } from '../../config/logger';
import { inTransaction } from '../../config/transactions';

/**
 * Position and balance are separate writes, so settlementPending covers the
 * gap between them. While it's set, recomputeEquity won't let the rule engine
 * act on the account, and if the process dies in the gap the flag stays and
 * the reconciliation sweep reports the position. Without it that loss is
 * invisible: ledger and balance both skip it, so they still agree.
 */
async function markSettled(position: IPosition): Promise<void> {
  await Position.updateOne({ _id: position._id }, { $unset: { settlementPending: '' } });
  position.settlementPending = undefined;
}

export interface CloseOutcome {
  position: IPosition;
  pnl: number;
}

/**
 * Atomically transitions one open position to closed and credits the
 * account balance via $inc (never read-modify-write). Returns null if the
 * position was already closed/cancelled by a concurrent request (e.g. a
 * manual close racing the SL/TP monitor on the same quote tick), if no live
 * quote is available for the position itself, or if no fresh rate is
 * available to convert its PnL to USD - callers decide how to treat that.
 */
export async function closePositionAtomic(positionId: string, reason: IPosition['closeReason']): Promise<CloseOutcome | null> {
  const position = await Position.findById(positionId);
  if (!position || position.status !== 'open' || !position.openPrice || !position.openedAt) return null;

  const quote = marketDataService.getFreshQuote(position.symbol);
  if (!quote) return null;

  // Same refusal as a stale primary quote above: settling real,
  // balance-changing PnL from a guessed conversion rate is categorically
  // worse than refusing to close - a refused close is retryable next tick,
  // a wrong settlement is not.
  const conversionRate = getQuoteCurrencyToUsdRate(position.symbol);
  if (conversionRate === null) return null;

  const spec = getSymbolSpec(position.symbol);
  const closePrice = position.side === 'buy' ? quote.bid : quote.ask;
  const pnl = computePnl(position.side, position.openPrice, closePrice, position.lotSize, spec.contractSize, conversionRate);
  // Forex/metals' whole $7/lot fee is charged here (round-turn, nothing was
  // charged at open); crypto's close-side percentage adds to whatever was
  // already charged when this position opened.
  const closeCommission = computeCloseCommission(spec, closePrice, position.lotSize);
  const totalCommission = (position.commission ?? 0) + closeCommission;

  // One transaction from here to the ledger, where the database supports it:
  // a crash part-way can then never close a position without crediting it.
  // The settlementPending marker still covers databases without transactions.
  const settled = await inTransaction(async () => {
    // The status:'open' filter is what makes this atomic: if two requests
    // race to close the same position, only the one that actually flips the
    // status document wins and credits the balance - the loser gets null back
    // instead of silently double-crediting/debiting the account.
    const updated = await Position.findOneAndUpdate(
      { _id: positionId, status: 'open' },
      { $set: { status: 'closed', closePrice, closedAt: new Date(), pnl, closeReason: reason, commission: totalCommission, settlementPending: true } },
      { new: true },
    );
    if (!updated) return null;

    let account = await TradingAccount.findByIdAndUpdate(updated.tradingAccountId, { $inc: { balance: pnl - closeCommission } }, { new: true });
    await markSettled(updated);
    if (!account) return { updated, account: null };

    // Negative-balance protection: a large enough loss (a fast gap between
    // ticks, or a big lot size) can in principle drive balance below zero.
    // Real brokers never let a leveraged retail account owe them money past
    // zero, and there's no reason a funded evaluation account should either.
    // Conditioned on balance still being negative so two concurrent floors
    // (e.g. this close racing another) are idempotent rather than corrupting.
    if (account.balance < 0) {
      const beforeFloor = account.balance;
      account = (await TradingAccount.findOneAndUpdate({ _id: account._id, balance: { $lt: 0 } }, { $set: { balance: 0 } }, { new: true })) ?? account;
      if (account.balance !== beforeFloor) {
        await LedgerService.record({
          tradingAccountId: account._id,
          type: 'SYSTEM_CORRECTION',
          amount: account.balance - beforeFloor,
          balanceAfter: account.balance,
          description: 'Negative-balance protection floored the account at zero',
        });
      }
    }

    await Trade.create({
      tradingAccountId: account._id,
      userId: account.userId,
      positionId: updated._id,
      symbol: updated.symbol,
      side: updated.side,
      action: 'close',
      lotSize: updated.lotSize,
      price: closePrice,
      pnl,
      commission: closeCommission,
      balanceAfter: account.balance,
      equityAfter: account.equity,
    });

    // Ledger mirrors what the atomic $inc above already applied. PnL and
    // commission are separate entries so the ledger can answer "how much did
    // fees cost this account" without re-deriving it from trades.
    await LedgerService.record({
      tradingAccountId: account._id,
      type: 'TRADE_REALIZED_PNL',
      amount: pnl,
      balanceAfter: account.balance,
      referenceType: 'Position',
      referenceId: String(updated._id),
      description: `${updated.side} ${updated.lotSize} ${updated.symbol} closed (${reason})`,
    });
    if (closeCommission > 0) {
      await LedgerService.record({
        tradingAccountId: account._id,
        type: 'COMMISSION',
        amount: -closeCommission,
        balanceAfter: account.balance,
        referenceType: 'Position',
        referenceId: String(updated._id),
        description: `Close commission on ${updated.symbol}`,
      });
    }
    return { updated, account };
  });
  if (!settled) return null;

  if (settled.account) {
    emitToSocketBus('trade:update', { accountId: String(settled.account._id), position: settled.updated.toObject() });
  }

  return { position: settled.updated, pnl };
}

/**
 * Closes only part of an open position's lot size, realizing PnL for that
 * portion while the remainder stays open at the original entry price/time
 * (matches MT5 partial-close semantics - the remaining lots are not a new
 * position). Returns null under the same conditions as closePositionAtomic,
 * plus if `lotSizeToClose` isn't strictly less than the position's current
 * lot size (callers should full-close via closePositionAtomic instead).
 */
export async function closePositionPartialAtomic(positionId: string, lotSizeToClose: number, _reason: IPosition['closeReason']): Promise<CloseOutcome | null> {
  // Unlike a full close, a partial close never sets Position.closeReason -
  // the position stays open, and that field documents how the position's
  // *final* close happened, not every partial trim along the way. The
  // parameter stays in the signature to match closePositionAtomic's shape
  // (both are called the same way from execution.service.ts's closePosition)
  // even though this function itself doesn't use it.
  const position = await Position.findById(positionId);
  if (!position || position.status !== 'open' || !position.openPrice || !position.openedAt) return null;
  if (lotSizeToClose <= 0 || lotSizeToClose >= position.lotSize) return null;

  const quote = marketDataService.getFreshQuote(position.symbol);
  if (!quote) return null;

  // Same refusal as closePositionAtomic - see comment there.
  const conversionRate = getQuoteCurrencyToUsdRate(position.symbol);
  if (conversionRate === null) return null;

  const spec = getSymbolSpec(position.symbol);
  const closePrice = position.side === 'buy' ? quote.bid : quote.ask;
  const pnl = computePnl(position.side, position.openPrice, closePrice, lotSizeToClose, spec.contractSize, conversionRate);
  // Proportional to the fraction actually being closed, not the position's
  // full lot size.
  const closeCommission = computeCloseCommission(spec, closePrice, lotSizeToClose);
  const totalCommission = (position.commission ?? 0) + closeCommission;
  const remainingLotSize = Math.round((position.lotSize - lotSizeToClose) * 100) / 100;

  // Same single transaction as closePositionAtomic.
  const settled = await inTransaction(async () => {
    // Compare-and-swap on the exact lotSize just read (not $inc): lets us
    // round the remainder to 2dp ourselves - raw float subtraction of lot
    // sizes (e.g. 0.1 - 0.03) doesn't land on a clean decimal otherwise - while
    // still guarding against a concurrent partial/full close racing this one.
    const updated = await Position.findOneAndUpdate(
      { _id: positionId, status: 'open', lotSize: position.lotSize },
      { $set: { lotSize: remainingLotSize, commission: totalCommission, settlementPending: true } },
      { new: true },
    );
    if (!updated) return null;

    let account = await TradingAccount.findByIdAndUpdate(updated.tradingAccountId, { $inc: { balance: pnl - closeCommission } }, { new: true });
    await markSettled(updated);
    if (!account) return { updated, account: null };

    if (account.balance < 0) {
      const beforeFloor = account.balance;
      account = (await TradingAccount.findOneAndUpdate({ _id: account._id, balance: { $lt: 0 } }, { $set: { balance: 0 } }, { new: true })) ?? account;
      if (account.balance !== beforeFloor) {
        await LedgerService.record({
          tradingAccountId: account._id,
          type: 'SYSTEM_CORRECTION',
          amount: account.balance - beforeFloor,
          balanceAfter: account.balance,
          description: 'Negative-balance protection floored the account at zero',
        });
      }
    }

    await Trade.create({
      tradingAccountId: account._id,
      userId: account.userId,
      positionId: updated._id,
      symbol: updated.symbol,
      side: updated.side,
      action: 'partial_close',
      lotSize: lotSizeToClose,
      price: closePrice,
      pnl,
      commission: closeCommission,
      balanceAfter: account.balance,
      equityAfter: account.equity,
    });

    await LedgerService.record({
      tradingAccountId: account._id,
      type: 'TRADE_REALIZED_PNL',
      amount: pnl,
      balanceAfter: account.balance,
      referenceType: 'Position',
      referenceId: String(updated._id),
      description: `${updated.side} ${lotSizeToClose} ${updated.symbol} partially closed (${_reason})`,
    });
    if (closeCommission > 0) {
      await LedgerService.record({
        tradingAccountId: account._id,
        type: 'COMMISSION',
        amount: -closeCommission,
        balanceAfter: account.balance,
        referenceType: 'Position',
        referenceId: String(updated._id),
        description: `Partial-close commission on ${updated.symbol}`,
      });
    }
    return { updated, account };
  });
  if (!settled) return null;

  if (settled.account) {
    emitToSocketBus('trade:update', { accountId: String(settled.account._id), position: settled.updated.toObject() });
  }

  return { position: settled.updated, pnl };
}

/**
 * Used when an account is breached/frozen and must stop carrying market
 * risk immediately - without this, positions stay open indefinitely after
 * a breach since nothing else in the system ever force-closes them.
 */
export async function forceCloseAllOpenPositions(accountId: string, reason: IPosition['closeReason']): Promise<void> {
  const openPositions = await Position.find({ tradingAccountId: accountId, status: 'open' }).select('_id symbol');
  for (const p of openPositions) {
    const outcome = await closePositionAtomic(String(p._id), reason);
    if (!outcome) {
      logger.error({ accountId, positionId: String(p._id), symbol: p.symbol }, 'Force-close failed - no live quote available for breached account position');
    }
  }
}
