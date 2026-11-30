import { TradingAccount, ITradingAccount } from '../../models/TradingAccount';
import { Position, IPosition } from '../../models/Position';
import { Trade } from '../../models/Trade';
import { EquitySnapshot } from '../../models/EquitySnapshot';
import { RuleViolation } from '../../models/RuleViolation';
import { AppError } from '../../common/errors/AppError';
import { getSymbolSpec } from '../market-data/symbols';
import { marketDataService } from '../market-data/marketData.service';
import { simulatedExecutionProvider } from './simulatedExecutionProvider';
import { computeMarginRequired, computePnl, effectiveLeverage } from './pnl.util';
import { getQuoteCurrencyToUsdRate, getQuoteCurrencyToUsdRateLastKnown } from './quoteConversion';
import { withKeyedMutex } from '../../common/utils/keyedMutex';
import { checkLotSizeConsistency } from '../rule-engine/lotSizeConsistency.rules';
import { checkNewsRestriction } from '../rule-engine/newsRestriction.rules';
import { getNewsCalendarProvider } from '../rule-engine/newsCalendarProvider';
import { RuleEngineService } from '../rule-engine/ruleEngine.service';
import { FraudEngineService } from '../fraud-engine/fraudEngine.service';
import { emitToSocketBus } from '../../sockets/socketBus';
import { AuditService } from '../audit/audit.service';
import { dayKeyFromDate } from '../rule-engine/tradingDays.rules';
import { AuthPayload } from '../../common/types/express';
import { closePositionAtomic, closePositionPartialAtomic } from './closePositionCore';
import { assertValidStopLossTakeProfit, assertValidLotSize } from './orderValidation.util';
import { assertMinimumHoldingSatisfied, assertExitNotTightenedDuringHold } from './positionExitPolicy';
import { isMarketOpenForCategory } from '../market-data/marketHours';
import { LedgerService } from '../ledger/ledger.service';
import { computeOpenCommission } from './commission.util';

const newsCalendarProvider = getNewsCalendarProvider();
const EQUITY_SNAPSHOT_MIN_INTERVAL_MS = 60_000;
const lastSnapshotAt = new Map<string, number>();
const STAFF_ROLES = ['admin', 'super_admin', 'risk_manager'];

/** Float-sum guard for aggregate lot comparisons - 0.1+0.2 style artifacts must not reject an order that exactly meets its cap. */
const LOT_EPSILON = 1e-9;

/**
 * ruleSet.symbolMaxLots is a Mongoose Map on hydrated documents but a plain
 * object after .lean()/JSON round-trips - normalize both shapes.
 */
function symbolMaxLotFor(ruleSet: { symbolMaxLots?: Record<string, number> | Map<string, number> }, symbol: string): number | undefined {
  const caps = ruleSet.symbolMaxLots;
  if (!caps) return undefined;
  return caps instanceof Map ? caps.get(symbol) : caps[symbol];
}

function assertOwnerOrStaff(ownerUserId: unknown, auth: AuthPayload): void {
  if (STAFF_ROLES.includes(auth.role)) return;
  if (String(ownerUserId) !== auth.sub) throw AppError.notFound('Trading account not found');
}

/** Used by system-triggered actions (SL/TP auto-close) that have no end-user request behind them. */
export const SYSTEM_AUTH: AuthPayload = { sub: 'system', role: 'super_admin', email: 'system@internal', tokenVersion: 0 };

export interface OrderContext {
  ip?: string;
  deviceFingerprint?: string;
}

export interface PlaceOrderInput {
  tradingAccountId: string;
  symbol: string;
  side: 'buy' | 'sell';
  orderType: 'market' | 'limit' | 'stop';
  lotSize: number;
  requestedPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  trailingStopPips?: number;
  clientOrderId?: string;
  expiresAt?: string;
}

/**
 * Sum of margin committed to every open + pending position on the account,
 * so a new order can be checked against *free* margin instead of gross
 * equity - without this, a trader could open several positions that each
 * individually pass a margin check but cumulatively exceed what the
 * account's leverage should allow.
 */
async function computeMarginUsed(accountId: unknown, leverage: number, excludePositionId?: string): Promise<number> {
  const filter: Record<string, unknown> = { tradingAccountId: accountId, status: { $in: ['open', 'pending'] } };
  if (excludePositionId) filter._id = { $ne: excludePositionId };
  const positions = await Position.find(filter).select('symbol lotSize openPrice requestedPrice');

  let total = 0;
  for (const p of positions) {
    const spec = getSymbolSpec(p.symbol);
    const referencePrice = p.openPrice ?? p.requestedPrice ?? marketDataService.getQuote(p.symbol)?.bid;
    if (!referencePrice) continue;
    // Last-known rate, not fresh-only: margin here is an estimate of risk
    // already on the books, and skipping an existing position because its
    // conversion pair paused would UNDERSTATE margin used - quietly freeing
    // margin that's actually committed. A rate is only ever null when no
    // conversion quote has been seen at all (same rarity class as the
    // no-referencePrice skip above).
    const rate = getQuoteCurrencyToUsdRateLastKnown(p.symbol);
    if (rate === null) continue;
    total += computeMarginRequired(referencePrice, p.lotSize, spec.contractSize, effectiveLeverage(leverage, spec), rate);
  }
  return total;
}

async function recomputeEquity(account: ITradingAccount): Promise<number> {
  const openPositions = await Position.find({ tradingAccountId: account._id, status: 'open' });

  // Each position is valued at its last-known price rather than dropped. A
  // dropped position counts as flat, so a quiet winner would turn a loser on
  // another pair into a false, permanent breach, and a quiet loser would hide
  // a real one. A last-known price during a feed gap is still a guess, so
  // fullyPriced tells the rule engine not to act on this equity. When the
  // market is shut, the last price IS the correct mark, so it doesn't count.
  let floatingPnl = 0;
  let fullyPriced = !(await Position.exists({ tradingAccountId: account._id, settlementPending: true }));
  for (const position of openPositions) {
    if (!position.openPrice) continue;
    const spec = getSymbolSpec(position.symbol);
    const marketOpen = isMarketOpenForCategory(spec.category, new Date());

    const freshQuote = marketDataService.getFreshQuote(position.symbol);
    const quote = freshQuote ?? marketDataService.getQuote(position.symbol);
    if (!freshQuote && marketOpen) fullyPriced = false;
    if (!quote) {
      fullyPriced = false;
      continue;
    }

    const freshRate = getQuoteCurrencyToUsdRate(position.symbol);
    const conversionRate = freshRate ?? getQuoteCurrencyToUsdRateLastKnown(position.symbol);
    if (freshRate === null && marketOpen) fullyPriced = false;
    if (conversionRate === null) {
      fullyPriced = false;
      continue;
    }

    const closePrice = position.side === 'buy' ? quote.bid : quote.ask;
    floatingPnl += computePnl(position.side, position.openPrice, closePrice, position.lotSize, spec.contractSize, conversionRate);
  }

  // Balance is read after the positions, not taken from the caller's copy: a
  // close that lands in between is then seen on both sides, or flagged above
  // by settlementPending, rather than losing its PnL from equity.
  const latest = await TradingAccount.findById(account._id).select('balance').lean();
  const balance = latest?.balance ?? account.balance;

  account.equity = balance + floatingPnl;
  account.highestEquity = Math.max(account.highestEquity, account.equity);
  account.equityFullyPriced = fullyPriced;
  await account.save();

  const marginUsed = await computeMarginUsed(account._id, account.leverage);

  const accountId = String(account._id);
  const now = Date.now();
  if (now - (lastSnapshotAt.get(accountId) ?? 0) >= EQUITY_SNAPSHOT_MIN_INTERVAL_MS) {
    lastSnapshotAt.set(accountId, now);
    await EquitySnapshot.create({
      tradingAccountId: account._id,
      balance,
      equity: account.equity,
      floatingPnl,
      marginUsed,
      freeMargin: account.equity - marginUsed,
      dayKey: dayKeyFromDate(new Date()),
    });
  }

  emitToSocketBus('account:equity_update', {
    accountId,
    balance,
    equity: account.equity,
    floatingPnl,
  });

  return floatingPnl;
}

async function assertAccountTradable(accountId: string, auth: AuthPayload): Promise<ITradingAccount> {
  const account = await TradingAccount.findById(accountId);
  if (!account) throw AppError.notFound('Trading account not found');
  assertOwnerOrStaff(account.userId, auth);
  if (account.status !== 'active') throw AppError.forbidden(`Account is ${account.status} and cannot trade`);
  return account;
}

/**
 * Creates a position, but if a concurrent request with the identical
 * clientOrderId won a race against this exact insert (both passed
 * placeOrder's earlier existence check before either had committed), return
 * the winner's document via the unique index's duplicate-key rejection
 * instead of surfacing a confusing 500 to the loser. `created: false` tells
 * the caller the winning request already recorded its own Trade for this
 * position, so it must not create a second one.
 */
async function createPositionIdempotent(
  payload: Record<string, unknown> & { tradingAccountId: unknown; clientOrderId?: string },
): Promise<{ position: IPosition; created: boolean }> {
  try {
    return { position: await Position.create(payload), created: true };
  } catch (err) {
    if (payload.clientOrderId && err instanceof Error && err.message.includes('E11000')) {
      const existing = await Position.findOne({ tradingAccountId: payload.tradingAccountId, clientOrderId: payload.clientOrderId });
      if (existing) return { position: existing, created: false };
    }
    throw err;
  }
}

async function placeOrderCore(input: PlaceOrderInput, context: OrderContext, auth: AuthPayload): Promise<IPosition> {
  const account = await assertAccountTradable(input.tradingAccountId, auth);
  const spec = getSymbolSpec(input.symbol);

    // Idempotent replay: a double-click or a network-level retry of the
    // exact same submit (same clientOrderId) returns the position already
    // created for it instead of opening a second one. Checked before any of
    // the expensive fill/margin work below, not just as a cheap early exit.
    if (input.clientOrderId) {
      const existing = await Position.findOne({ tradingAccountId: account._id, clientOrderId: input.clientOrderId });
      if (existing) return existing;
    }

    assertValidLotSize(input.lotSize);
    if (input.lotSize > account.ruleSet.maxLotSize) {
      throw AppError.badRequest(`Lot size exceeds the account's maximum of ${account.ruleSet.maxLotSize}`);
    }

    // Symbol-level cap: both a per-order ceiling and an AGGREGATE cap
    // across simultaneous open+pending positions in that symbol - without
    // the aggregate half, five 1-lot orders would sail past a 2-lot symbol
    // cap that a single 5-lot order gets rejected on. Same aggregation for
    // the account-wide lot cap. Both limits only exist on rule sets that
    // explicitly configure them; the mutex serializing placeOrder per
    // account makes the read-sum-check here race-free against a concurrent
    // second order.
    const symbolCap = symbolMaxLotFor(account.ruleSet, input.symbol);
    if (symbolCap !== undefined && input.lotSize > symbolCap) {
      throw AppError.badRequest(`Lot size exceeds the ${input.symbol} maximum of ${symbolCap} on this account`);
    }
    if (symbolCap !== undefined || account.ruleSet.maxAggregateLots !== undefined) {
      const openOrPending = await Position.find({ tradingAccountId: account._id, status: { $in: ['open', 'pending'] } }).select('symbol lotSize');
      if (symbolCap !== undefined) {
        const symbolLots = openOrPending.filter((p) => p.symbol === input.symbol).reduce((s, p) => s + p.lotSize, 0);
        if (symbolLots + input.lotSize > symbolCap + LOT_EPSILON) {
          throw AppError.badRequest(
            `This order would take ${input.symbol} exposure to ${(symbolLots + input.lotSize).toFixed(2)} lots - the aggregate maximum on this account is ${symbolCap}`,
          );
        }
      }
      if (account.ruleSet.maxAggregateLots !== undefined) {
        const totalLots = openOrPending.reduce((s, p) => s + p.lotSize, 0);
        if (totalLots + input.lotSize > account.ruleSet.maxAggregateLots + LOT_EPSILON) {
          throw AppError.badRequest(
            `This order would take total exposure to ${(totalLots + input.lotSize).toFixed(2)} lots - the aggregate maximum on this account is ${account.ruleSet.maxAggregateLots}`,
          );
        }
      }
    }

    // Hedging gate: with hedgingAllowed explicitly false, an order whose
    // direction opposes ANY open or pending position in the same symbol is
    // rejected outright - pending orders count because a resting opposite
    // limit/stop is just a hedge with a fuse. Runs inside the per-account
    // placeOrder mutex, so two "simultaneous" opposite submissions
    // serialize and the second one fails here rather than both slipping
    // through the read-then-check window. Absent/true = allowed (legacy
    // accounts keep their purchased terms).
    if (account.ruleSet.hedgingAllowed === false) {
      const oppositeSide = input.side === 'buy' ? 'sell' : 'buy';
      const opposing = await Position.exists({
        tradingAccountId: account._id,
        symbol: input.symbol,
        side: oppositeSide,
        status: { $in: ['open', 'pending'] },
      });
      if (opposing) {
        throw new AppError(
          `Hedging is not allowed on this account - close or cancel your ${oppositeSide.toUpperCase()} ${input.symbol} position first`,
          400,
          'HEDGING_NOT_ALLOWED',
        );
      }
    }

    const openCount = await Position.countDocuments({ tradingAccountId: account._id, status: { $in: ['open', 'pending'] } });
    if (openCount >= account.ruleSet.maxPositions) {
      throw AppError.badRequest(`Maximum open positions (${account.ruleSet.maxPositions}) reached`);
    }

    if (!account.ruleSet.newsTradingAllowed) {
      const events = await newsCalendarProvider.getUpcomingEvents(input.symbol, Date.now() - 3_600_000, Date.now() + 3_600_000);
      const newsCheck = checkNewsRestriction(Date.now(), events, account.ruleSet.newsBufferMinutes);
      if (newsCheck.restricted) {
        throw AppError.forbidden(`Trading is restricted within ${account.ruleSet.newsBufferMinutes} minutes of a high-impact news event`);
      }
    }

    if (account.ruleSet.lotSizeConsistency) {
      const recentTrades = await Trade.find({ tradingAccountId: account._id, action: 'open' }).sort({ createdAt: -1 }).limit(20).lean();
      const lotSizeCheck = checkLotSizeConsistency(recentTrades.map((t) => t.lotSize), input.lotSize);
      if (lotSizeCheck.violated) {
        await RuleViolation.create({
          tradingAccountId: account._id,
          userId: account.userId,
          type: 'lot_size_consistency',
          severity: 'warning',
          details: { ...lotSizeCheck, attemptedLotSize: input.lotSize },
          triggeredAt: new Date(),
        });
      }
    }

    let position: IPosition;

    if (input.orderType === 'market') {
      const fill = await simulatedExecutionProvider.fillMarketOrder({ symbol: input.symbol, side: input.side, lotSize: input.lotSize });
      assertValidStopLossTakeProfit(input.side, fill.price, input.stopLoss, input.takeProfit);

      const marginUsed = await computeMarginUsed(account._id, account.leverage);
      // Unlike computeMarginUsed's existing-position estimate, a NEW order
      // with an unpriceable margin is simply rejected - opening exposure
      // whose size can't be measured is never acceptable.
      const marginRate = getQuoteCurrencyToUsdRateLastKnown(input.symbol);
      if (marginRate === null) throw AppError.badRequest('Unable to price margin for this symbol - market data unavailable');
      const marginRequired = computeMarginRequired(fill.price, input.lotSize, spec.contractSize, effectiveLeverage(account.leverage, spec), marginRate);
      if (marginRequired > account.equity - marginUsed) {
        throw AppError.badRequest('Insufficient free margin for this order');
      }

      // Forex/metals charge nothing here - their $7/lot fee is a single
      // round-turn charge collected on close. Crypto has no round-turn lot
      // convention, so it's charged per side; this is the open-side charge.
      const openCommission = computeOpenCommission(spec, fill.price, input.lotSize);

      const created = await createPositionIdempotent({
        tradingAccountId: account._id,
        userId: account.userId,
        symbol: input.symbol,
        side: input.side,
        orderType: 'market',
        status: 'open',
        lotSize: input.lotSize,
        openPrice: fill.price,
        stopLoss: input.stopLoss,
        takeProfit: input.takeProfit,
        trailingStopPips: input.trailingStopPips,
        openedAt: fill.filledAt,
        clientOrderId: input.clientOrderId,
        commission: openCommission,
      });
      position = created.position;

      // A race loss means the winning concurrent request already recorded
      // its own Trade for this exact position - recording a second one here
      // would double-count the fill for the same clientOrderId.
      if (created.created) {
        if (openCommission > 0) {
          // $inc keeps the DB write atomic under concurrency; mirroring the
          // decrement into the in-memory `account` document keeps the
          // Trade.balanceAfter below and the recomputeEquity(account) call
          // further down consistent with what's now actually in the DB.
          await TradingAccount.updateOne({ _id: account._id }, { $inc: { balance: -openCommission } });
          account.balance -= openCommission;
          await LedgerService.record({
            tradingAccountId: account._id,
            type: 'COMMISSION',
            amount: -openCommission,
            balanceAfter: account.balance,
            referenceType: 'Position',
            referenceId: String(position._id),
            description: `Open commission on ${input.symbol}`,
          });
        }
        await Trade.create({
          tradingAccountId: account._id,
          userId: account.userId,
          positionId: position._id,
          symbol: input.symbol,
          side: input.side,
          action: 'open',
          lotSize: input.lotSize,
          price: fill.price,
          commission: openCommission,
          balanceAfter: account.balance,
          equityAfter: account.equity,
          ip: context.ip,
          deviceFingerprint: context.deviceFingerprint,
          executionLatencyMs: fill.latencyMs,
        });
      }
    } else {
      if (!input.requestedPrice) throw AppError.badRequest('requestedPrice is required for limit/stop orders');
      assertValidStopLossTakeProfit(input.side, input.requestedPrice, input.stopLoss, input.takeProfit);

      let expiresAt: Date | undefined;
      if (input.expiresAt) {
        expiresAt = new Date(input.expiresAt);
        if (expiresAt.getTime() <= Date.now()) throw AppError.badRequest('Expiry must be in the future');
      }

      const marginUsed = await computeMarginUsed(account._id, account.leverage);
      const marginRate = getQuoteCurrencyToUsdRateLastKnown(input.symbol);
      if (marginRate === null) throw AppError.badRequest('Unable to price margin for this symbol - market data unavailable');
      const marginRequired = computeMarginRequired(input.requestedPrice, input.lotSize, spec.contractSize, effectiveLeverage(account.leverage, spec), marginRate);
      if (marginRequired > account.equity - marginUsed) {
        throw AppError.badRequest('Insufficient free margin for this order');
      }

      const created = await createPositionIdempotent({
        tradingAccountId: account._id,
        userId: account.userId,
        symbol: input.symbol,
        side: input.side,
        orderType: input.orderType,
        status: 'pending',
        lotSize: input.lotSize,
        requestedPrice: input.requestedPrice,
        stopLoss: input.stopLoss,
        takeProfit: input.takeProfit,
        trailingStopPips: input.trailingStopPips,
        clientOrderId: input.clientOrderId,
        expiresAt,
      });
      position = created.position;
    }

    // Re-verify the account is still active: `account`'s tradability was
    // confirmed at the very top of this function (assertAccountTradable),
    // and everything since then - the news-calendar call, fillMarketOrder,
    // the position insert itself - is enough real time for a concurrent
    // breach (a price tick independently triggering positionMonitor ->
    // RuleEngineService.evaluateAccount on this same account) to have
    // already flipped it to 'breached' and force-closed every position
    // that existed *before* this one - which, by definition, this new
    // position wasn't part of, since it didn't exist yet. Left unchecked,
    // a breached/suspended account could end up holding live market
    // exposure indefinitely: nothing else ever re-scans it once breached.
    const stillActive = await TradingAccount.exists({ _id: account._id, status: 'active' });
    if (!stillActive) {
      if (position.status === 'open') {
        await closePositionAtomic(String(position._id), 'account_breach');
      } else if (position.status === 'pending') {
        await Position.findOneAndUpdate({ _id: position._id, status: 'pending' }, { $set: { status: 'cancelled' } });
      }
      throw AppError.forbidden('Account is no longer active - this order could not be allowed to stand and was reversed');
    }

    // Re-fetch, not recomputeEquity(account) directly: `account` was loaded
    // at the top of this function, and everything in between (the news-
    // calendar network call, fillMarketOrder, Trade.create, the commission
    // $inc above) is enough real time for a concurrent close/swap on this
    // same account to have already changed `balance` in the database.
    // recomputeEquity both reads AND persists `equity = balance +
    // floatingPnl` on whatever document it's given, so calling it on this
    // stale copy would overwrite that concurrent change with a number
    // computed from the old balance - silently discarding real money on
    // the crypto commission path (which mutates balance via $inc then
    // mirrors it into this same stale doc) and feeding a wrong equity into
    // the rule-engine breach check right below, same as closePosition
    // already re-fetches before its own recomputeEquity call.
    const refreshedAccount = await TradingAccount.findById(account._id);
    if (refreshedAccount) await recomputeEquity(refreshedAccount);
    await RuleEngineService.evaluateAccount(String(account._id));
    void FraudEngineService.evaluateUser(String(account.userId), String(account._id));

    emitToSocketBus('trade:update', { accountId: String(account._id), position: position.toObject() });

    return position;
}

export const ExecutionService = {
  async placeOrder(input: PlaceOrderInput, context: OrderContext, auth: AuthPayload): Promise<IPosition> {
    // Serialized per account: closes the check-then-act window where two
    // genuinely different concurrent orders (different clientOrderIds, so
    // the idempotency index doesn't dedupe them) both read the same
    // marginUsed/openCount and both pass limits the pair of them together
    // violates. See keyedMutex.ts for the single-process scope caveat.
    return withKeyedMutex(`placeOrder:${input.tradingAccountId}`, () => placeOrderCore(input, context, auth));
  },

  async fillPendingOrder(positionId: string): Promise<IPosition | null> {
    const position = await Position.findById(positionId);
    if (!position || position.status !== 'pending') return null;

    const account = await TradingAccount.findById(position.tradingAccountId);
    if (!account || account.status !== 'active') return null;

    // Same rule as placing the order: a stop resting through the release
    // must not fill inside the window. It stays pending for the next tick.
    if (!account.ruleSet.newsTradingAllowed) {
      const events = await newsCalendarProvider.getUpcomingEvents(position.symbol, Date.now() - 3_600_000, Date.now() + 3_600_000);
      if (checkNewsRestriction(Date.now(), events, account.ruleSet.newsBufferMinutes).restricted) return null;
    }

    const spec = getSymbolSpec(position.symbol);
    const fill = await simulatedExecutionProvider.fillMarketOrder({ symbol: position.symbol, side: position.side, lotSize: position.lotSize });

    // Equity can have moved since this order was placed - re-check margin
    // at trigger time rather than filling unconditionally, otherwise a
    // pending order can open a position the account can no longer support.
    const marginUsed = await computeMarginUsed(account._id, account.leverage, String(position._id));
    // Rate unavailable (no conversion quote ever seen) -> leave the order
    // pending and let the next tick retry, rather than cancelling a
    // trader's order over our own data gap or filling unpriceable exposure.
    const marginRate = getQuoteCurrencyToUsdRateLastKnown(position.symbol);
    if (marginRate === null) return null;
    const marginRequired = computeMarginRequired(fill.price, position.lotSize, spec.contractSize, effectiveLeverage(account.leverage, spec), marginRate);
    if (marginRequired > account.equity - marginUsed) {
      // CAS guard here too: a concurrent cancel/fill on this exact position
      // must not be silently overwritten by this branch either.
      const cancelled = await Position.findOneAndUpdate({ _id: positionId, status: 'pending' }, { $set: { status: 'cancelled' } }, { new: true });
      if (!cancelled) return null;
      emitToSocketBus('trade:update', { accountId: String(account._id), position: cancelled.toObject() });
      return null;
    }

    const openCommission = computeOpenCommission(spec, fill.price, position.lotSize);

    // Atomic pending -> open transition, not a plain save(): socketBus's
    // EventEmitter doesn't await async listeners, so two overlapping
    // quote:tick handlers for the same symbol (very plausible at forex tick
    // cadence) can both reach this point concurrently for the same pending
    // order - only one findOneAndUpdate matching status:'pending' can win,
    // the other gets null back and must not proceed to fill it a second time.
    const updated = await Position.findOneAndUpdate(
      { _id: positionId, status: 'pending' },
      { $set: { status: 'open', openPrice: fill.price, openedAt: fill.filledAt, commission: openCommission } },
      { new: true },
    );
    if (!updated) return null;

    if (openCommission > 0) {
      await TradingAccount.updateOne({ _id: account._id }, { $inc: { balance: -openCommission } });
      account.balance -= openCommission;
      await LedgerService.record({
        tradingAccountId: account._id,
        type: 'COMMISSION',
        amount: -openCommission,
        balanceAfter: account.balance,
        referenceType: 'Position',
        referenceId: String(updated._id),
        description: `Open commission on ${updated.symbol}`,
      });
    }

    await Trade.create({
      tradingAccountId: account._id,
      userId: account.userId,
      positionId: updated._id,
      symbol: updated.symbol,
      side: updated.side,
      action: 'open',
      lotSize: updated.lotSize,
      price: fill.price,
      commission: openCommission,
      balanceAfter: account.balance,
      equityAfter: account.equity,
      executionLatencyMs: fill.latencyMs,
    });

    // Re-fetch before recomputeEquity - see the identical comment in
    // placeOrderCore above for why calling it on this function's own
    // long-held `account` copy risks clobbering a concurrent balance
    // change with a stale number.
    const refreshedAccount = await TradingAccount.findById(account._id);
    if (refreshedAccount) await recomputeEquity(refreshedAccount);
    emitToSocketBus('trade:update', { accountId: String(account._id), position: updated.toObject() });

    return updated;
  },

  async closePosition(positionId: string, reason: IPosition['closeReason'] = 'manual', auth: AuthPayload, lotSize?: number): Promise<IPosition> {
    const position = await Position.findById(positionId);
    if (!position) throw AppError.notFound('Position not found');
    assertOwnerOrStaff(position.userId, auth);
    if (position.status !== 'open') throw AppError.badRequest('Position is not open');
    if (lotSize !== undefined && lotSize <= 0) throw AppError.badRequest('Lot size to close must be greater than 0');
    if (lotSize !== undefined && lotSize > position.lotSize) throw AppError.badRequest('Lot size to close cannot exceed the open lot size');

    const account = await TradingAccount.findById(position.tradingAccountId);
    if (!account) throw AppError.notFound('Trading account not found');

    // Central exit policy - trader-initiated closes only (this method is
    // the single entry point for every user-facing close: full, partial,
    // UI, direct REST, and API-key trading). System exits (SL/TP, margin,
    // breach liquidation) call closePositionAtomic directly with their own
    // closeReason and are never subject to the holding gate; staff closes
    // are exempt so support/risk can always flatten an account.
    if (reason === 'manual' && !STAFF_ROLES.includes(auth.role)) {
      assertMinimumHoldingSatisfied(position, account.ruleSet);
    }

    if (!marketDataService.getFreshQuote(position.symbol)) throw AppError.badRequest(`No live quote available for ${position.symbol}`);
    if (!position.openPrice || !position.openedAt) throw AppError.internal('Position is missing open price/time');

    // The weekend-holding check used to live here, but it's provably
    // unreachable at this point: isWeekendHoldingViolation only returns
    // true when `now` itself falls inside the weekend window, while the
    // fresh-quote requirement just above can only pass when the market is
    // open (ticks are dropped during the window - see marketData.service.ts),
    // i.e. never at the same time. Real enforcement now lives in
    // jobs/weekendHoldingCheck.job.ts, which scans open positions
    // periodically *during* the window itself instead of at close time.

    // A lotSize strictly less than the position's current size is a partial
    // close (position stays open, smaller); omitted or equal to the full
    // size closes it entirely - both paths credit balance the same way.
    const isPartial = lotSize !== undefined && lotSize < position.lotSize;
    if (isPartial) assertValidLotSize(lotSize);
    const outcome = isPartial ? await closePositionPartialAtomic(positionId, lotSize, reason) : await closePositionAtomic(positionId, reason);
    if (!outcome) throw AppError.badRequest('Position is not open');

    const refreshedAccount = await TradingAccount.findById(account._id);
    if (refreshedAccount) await recomputeEquity(refreshedAccount);

    await RuleEngineService.evaluateAccount(String(account._id));

    return outcome.position;
  },

  async modifyPosition(
    positionId: string,
    updates: { stopLoss?: number | null; takeProfit?: number | null; trailingStopPips?: number | null; requestedPrice?: number },
    auth: AuthPayload,
  ): Promise<IPosition> {
    const position = await Position.findById(positionId);
    if (!position) throw AppError.notFound('Position not found');
    assertOwnerOrStaff(position.userId, auth);
    if (!['open', 'pending'].includes(position.status)) throw AppError.badRequest('Position cannot be modified');
    if (updates.requestedPrice !== undefined && position.status !== 'pending') {
      throw AppError.badRequest('Only a pending order can change its trigger price');
    }

    // A frozen/suspended/breached account shouldn't let a trader keep
    // adjusting risk controls on positions it can no longer place new
    // orders on - closing/cancelling (which only reduce exposure) still
    // stay allowed regardless of status. The equity/leverage fields are
    // only consulted further down when a trigger-price change forces a
    // margin re-check.
    const account = await TradingAccount.findById(position.tradingAccountId).select('status equity leverage ruleSet');
    if (!STAFF_ROLES.includes(auth.role)) {
      if (account && account.status !== 'active') {
        throw AppError.forbidden(`Account is ${account.status} and positions cannot be modified`);
      }
      if (account && position.status === 'open') assertExitNotTightenedDuringHold(position, account.ruleSet, updates, getSymbolSpec(position.symbol).pipSize);
    }

    const changingTrigger = updates.requestedPrice !== undefined;

    // A trigger-price change re-validates the order's EFFECTIVE stop loss/
    // take profit (whatever this request sets, or the values already on the
    // order) against the NEW trigger - otherwise moving the trigger across
    // an existing SL/TP leaves a config that either fires the moment the
    // order fills or can never fire at all. A plain SL/TP-only modify keeps
    // the narrower rule: only values actually being *set* need a
    // directional check (clearing/untouched fields don't).
    const stopLossToValidate = changingTrigger
      ? (updates.stopLoss === undefined ? position.stopLoss : updates.stopLoss ?? undefined)
      : updates.stopLoss ?? undefined;
    const takeProfitToValidate = changingTrigger
      ? (updates.takeProfit === undefined ? position.takeProfit : updates.takeProfit ?? undefined)
      : updates.takeProfit ?? undefined;
    if (stopLossToValidate !== undefined || takeProfitToValidate !== undefined) {
      let referencePrice: number;
      if (position.status === 'pending') {
        referencePrice = updates.requestedPrice ?? position.requestedPrice!;
      } else {
        // Same side-to-price mapping positionMonitor's isStopLossHit/
        // isTakeProfitHit use, so "valid" here means "won't hit on the very
        // next tick" - not some other arbitrary reference.
        const quote = marketDataService.getFreshQuote(position.symbol);
        if (!quote) throw AppError.badRequest(`No live quote available for ${position.symbol} right now`);
        referencePrice = position.side === 'buy' ? quote.bid : quote.ask;
      }
      assertValidStopLossTakeProfit(position.side, referencePrice, stopLossToValidate, takeProfitToValidate);
    }

    let result: IPosition;

    if (changingTrigger) {
      // Same free-margin gate placing this order at the new price would
      // face - without it, walking the trigger price upward after placement
      // quietly grows the order's margin requirement past what the account
      // could actually support at fill time. This order's own pending
      // margin is excluded since the new price replaces it.
      if (!account) throw AppError.notFound('Account not found');
      const spec = getSymbolSpec(position.symbol);
      const marginUsed = await computeMarginUsed(account._id, account.leverage, String(position._id));
      const marginRate = getQuoteCurrencyToUsdRateLastKnown(position.symbol);
      if (marginRate === null) throw AppError.badRequest('Unable to price margin for this symbol - market data unavailable');
      const marginRequired = computeMarginRequired(updates.requestedPrice!, position.lotSize, spec.contractSize, effectiveLeverage(account.leverage, spec), marginRate);
      if (marginRequired > account.equity - marginUsed) {
        throw AppError.badRequest('Insufficient free margin at the new trigger price');
      }

      // Atomic pending-gated update: if fillPendingOrder (or a cancel) wins
      // the race and flips status on the same tick, this must fail cleanly
      // instead of retroactively rewriting the trigger price of an order
      // that already filled at the old one.
      const set: Record<string, unknown> = { requestedPrice: updates.requestedPrice };
      const unset: Record<string, ''> = {};
      if (updates.stopLoss !== undefined) {
        if (updates.stopLoss === null) unset.stopLoss = '';
        else set.stopLoss = updates.stopLoss;
      }
      if (updates.takeProfit !== undefined) {
        if (updates.takeProfit === null) unset.takeProfit = '';
        else set.takeProfit = updates.takeProfit;
      }
      if (updates.trailingStopPips !== undefined) {
        if (updates.trailingStopPips === null) unset.trailingStopPips = '';
        else set.trailingStopPips = updates.trailingStopPips;
      }
      const updated = await Position.findOneAndUpdate(
        { _id: position._id, status: 'pending' },
        { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
        { new: true },
      );
      if (!updated) throw AppError.badRequest('This order was just filled or cancelled - refresh and try again');
      result = updated;
    } else {
      if (updates.stopLoss !== undefined) position.stopLoss = updates.stopLoss ?? undefined;
      if (updates.takeProfit !== undefined) position.takeProfit = updates.takeProfit ?? undefined;
      if (updates.trailingStopPips !== undefined) position.trailingStopPips = updates.trailingStopPips ?? undefined;
      await position.save();
      result = position;
    }

    await AuditService.log({
      actorId: String(position.userId),
      action: 'trading.position_modified',
      targetType: 'Position',
      targetId: positionId,
      metadata: updates,
    });

    // Same event every other position-mutating path emits - without it, a
    // second tab/device keeps showing the old SL/TP until its next manual
    // refresh.
    emitToSocketBus('trade:update', { accountId: String(result.tradingAccountId), position: result.toObject() });

    return result;
  },

  async cancelPendingOrder(positionId: string, auth: AuthPayload): Promise<IPosition> {
    const position = await Position.findById(positionId);
    if (!position) throw AppError.notFound('Position not found');
    assertOwnerOrStaff(position.userId, auth);
    if (position.status !== 'pending') throw AppError.badRequest('Only pending orders can be cancelled');

    // Atomic pending -> cancelled transition: if this loses a race against
    // fillPendingOrder (which may have already flipped status to 'open' or
    // 'cancelled' on the same tick), this correctly reports the order as no
    // longer cancellable instead of silently overwriting a fill that
    // already happened.
    const updated = await Position.findOneAndUpdate({ _id: positionId, status: 'pending' }, { $set: { status: 'cancelled' } }, { new: true });
    if (!updated) throw AppError.badRequest('Only pending orders can be cancelled');

    emitToSocketBus('trade:update', { accountId: String(updated.tradingAccountId), position: updated.toObject() });
    return updated;
  },

  async getOpenPositions(accountId: string) {
    return Position.find({ tradingAccountId: accountId, status: 'open' }).sort({ openedAt: -1 });
  },

  async getPendingOrders(accountId: string) {
    return Position.find({ tradingAccountId: accountId, status: 'pending' }).sort({ createdAt: -1 });
  },

  async getTradeHistory(accountId: string, page = 1, limit = 100) {
    const query = { tradingAccountId: accountId };
    const [items, total] = await Promise.all([
      Trade.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Trade.countDocuments(query),
    ]);
    return { items, total };
  },

  async getEquityHistory(accountId: string, limit = 500) {
    const snapshots = await EquitySnapshot.find({ tradingAccountId: accountId }).sort({ createdAt: -1 }).limit(limit).lean();
    return snapshots.reverse();
  },

  recomputeEquity,
};
