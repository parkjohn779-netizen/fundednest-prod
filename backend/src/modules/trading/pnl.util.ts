import { SymbolSpec } from '../market-data/types';

export type OrderSide = 'buy' | 'sell';

/**
 * Computes realized/floating P&L in USD for a position.
 *
 * `quoteCurrencyToUsdRate` converts 1 unit of the symbol's quote currency to
 * USD (1 when the quote currency already is USD, e.g. EURUSD/XAUUSD).
 * For USD-quote pairs this is always 1, so most of the symbol set needs no
 * conversion at all.
 */
export function computePnl(
  side: OrderSide,
  openPrice: number,
  closePrice: number,
  lotSize: number,
  contractSize: number,
  quoteCurrencyToUsdRate = 1,
): number {
  const direction = side === 'buy' ? 1 : -1;
  const priceDiff = (closePrice - openPrice) * direction;
  return priceDiff * contractSize * lotSize * quoteCurrencyToUsdRate;
}

/**
 * `price * contractSize * lotSize` is the notional in the symbol's QUOTE
 * currency, not USD - for USDJPY that's yen, ~160x the USD figure. Margin
 * is checked against a USD equity/balance, so the quote-currency notional
 * must be converted first, exactly like computePnl above. Without the rate
 * this overstated USDJPY margin ~160x (making JPY pairs effectively
 * untradeable past tiny lot sizes) and misstated every non-USD-quote
 * pair's margin check and freeMargin snapshot.
 */
export function computeMarginRequired(price: number, lotSize: number, contractSize: number, leverage: number, quoteCurrencyToUsdRate = 1): number {
  const notional = price * contractSize * lotSize * quoteCurrencyToUsdRate;
  return notional / leverage;
}

/** Account leverage capped by the symbol's own limit (e.g. crypto margins at 1:2 no matter the account's 1:100). */
export function effectiveLeverage(accountLeverage: number, spec: Pick<SymbolSpec, 'maxLeverage'>): number {
  return Math.min(accountLeverage, spec.maxLeverage ?? Number.POSITIVE_INFINITY);
}

export function computePipValue(spec: SymbolSpec, lotSize: number, quoteCurrencyToUsdRate = 1): number {
  return spec.pipSize * spec.contractSize * lotSize * quoteCurrencyToUsdRate;
}
