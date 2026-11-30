import { AppError } from '../../common/errors/AppError';

const LOT_STEP = 0.01;
const LOT_STEP_EPSILON = 1e-9;

/**
 * Rejects a lot size that doesn't land cleanly on the platform's 0.01 lot
 * step (e.g. 0.0333) instead of silently rounding it away. This matters
 * most for closePositionPartialAtomic, which rounds the *remainder* to 2dp
 * after a partial close - accepting an unclean input there means repeated
 * partial closes can drift the remaining lot size in ways the trader never
 * explicitly asked for.
 */
export function assertValidLotSize(lotSize: number): void {
  if (!(lotSize > 0)) throw AppError.badRequest('Lot size must be greater than 0');
  const steps = lotSize / LOT_STEP;
  if (Math.abs(steps - Math.round(steps)) > LOT_STEP_EPSILON) {
    throw AppError.badRequest(`Lot size must be in increments of ${LOT_STEP}`);
  }
}

/**
 * Rejects a stop loss/take profit that's on the wrong side of the market
 * for the given side - e.g. a buy's stop loss above (rather than below) the
 * reference price. Left unchecked, positionMonitor's isStopLossHit/
 * isTakeProfitHit would either fire on the very next tick (an unintended
 * instant close) or never fire at all, silently, for the life of the
 * position. `referencePrice` is the fill/requested price at order time, or
 * the live quote at modify time - callers decide which is appropriate.
 */
export function assertValidStopLossTakeProfit(side: 'buy' | 'sell', referencePrice: number, stopLoss?: number, takeProfit?: number): void {
  if (stopLoss !== undefined) {
    const invalid = side === 'buy' ? stopLoss >= referencePrice : stopLoss <= referencePrice;
    if (invalid) {
      throw AppError.badRequest(`Stop loss must be ${side === 'buy' ? 'below' : 'above'} the entry/current price for a ${side} position`);
    }
  }
  if (takeProfit !== undefined) {
    const invalid = side === 'buy' ? takeProfit <= referencePrice : takeProfit >= referencePrice;
    if (invalid) {
      throw AppError.badRequest(`Take profit must be ${side === 'buy' ? 'above' : 'below'} the entry/current price for a ${side} position`);
    }
  }
}
