import { marketDataService } from '../market-data/marketData.service';
import { logger } from '../../config/logger';

/**
 * Returns the rate to convert 1 unit of `symbol`'s quote currency to USD, or
 * `null` if no trustworthy rate is available right now. Direct-quote pairs
 * (XXXUSD) and metals already settle in USD (rate 1). USD-base pairs
 * (USDXXX) settle in XXX, so we invert the pair's own price. Cross pairs
 * (neither base nor quote is USD) fall back to the pair's own
 * quote-currency/USD pair if it's in our symbol set.
 *
 * Uses getFreshQuote, not getQuote - every other price feeding into PnL
 * (execution.service.ts's recomputeEquity, closePositionCore.ts's close
 * functions) already refuses to act on a stale primary quote, so this
 * conversion leg must not be the one place a frozen price silently sneaks
 * into equity math or real settlement. `null` covers both "never seen a
 * quote for this conversion pair" and "saw one, but it's stale" - callers
 * must treat it exactly like a stale primary quote (skip/refuse), not
 * substitute a guessed rate. A guessed `1` is a potentially huge error for
 * most currencies (e.g. treating 1 JPY as 1 USD is a ~150x error) - worse
 * than the bounded error of a position's contribution being omitted for a
 * tick. Logged loudly either way so ops sees this happened.
 */
/**
 * The synthetic pairs probed below (e.g. JPYUSD for a JPY-quoted cross) are
 * often NOT in the supported symbol set, and the provider chain can throw on
 * unknown symbols rather than answering undefined (hybridProvider routes by
 * symbol spec, and the spec lookup throws). A probe for "is this pair
 * quoted?" must treat that exactly like "not quoted" so the USDXXX-inversion
 * fallback still runs - letting the throw escape broke every JPY-cross close
 * in production (SL/TP, manual close, and breach liquidation all failed on
 * GBPJPY until the fallback could run).
 */
function probeFresh(symbol: string) {
  try {
    return marketDataService.getFreshQuote(symbol);
  } catch {
    return undefined;
  }
}

function probeLastKnown(symbol: string) {
  try {
    return marketDataService.getFreshQuote(symbol) ?? marketDataService.getQuote(symbol);
  } catch {
    return undefined;
  }
}

export function getQuoteCurrencyToUsdRate(symbol: string): number | null {
  if (symbol.endsWith('USD')) return 1;

  if (symbol.startsWith('USD')) {
    const quote = probeFresh(symbol);
    if (quote) return 1 / ((quote.bid + quote.ask) / 2);
    logger.error({ symbol }, 'No fresh quote available to convert this USD-base pair to USD - refusing to return a rate');
    return null;
  }

  const quoteCurrency = symbol.slice(3, 6);
  const usdPair = probeFresh(`${quoteCurrency}USD`);
  if (usdPair) return (usdPair.bid + usdPair.ask) / 2;

  const invertedPair = probeFresh(`USD${quoteCurrency}`);
  if (invertedPair) return 1 / ((invertedPair.bid + invertedPair.ask) / 2);

  logger.error({ symbol, quoteCurrency }, 'No fresh quote available for either XXXUSD or USDXXX conversion pair - refusing to return a rate');
  return null;
}

/**
 * Same conversion as getQuoteCurrencyToUsdRate but for MARGIN ESTIMATION,
 * not settlement: tries a fresh quote first, then falls back to the
 * last-known (possibly stale) one, returning null only when no quote has
 * ever been seen. Margin sizing is a risk *estimate*, not a
 * balance-changing settlement - a slightly stale conversion rate there is
 * far safer than the alternatives (refusing to compute margin at all, or
 * treating an unpriceable position's margin as zero, which would quietly
 * grant unlimited leverage). Settlement paths (PnL, swap) must keep using
 * the strict fresh-only variant above.
 */
export function getQuoteCurrencyToUsdRateLastKnown(symbol: string): number | null {
  if (symbol.endsWith('USD')) return 1;

  if (symbol.startsWith('USD')) {
    const quote = probeLastKnown(symbol);
    return quote ? 1 / ((quote.bid + quote.ask) / 2) : null;
  }

  const quoteCurrency = symbol.slice(3, 6);
  const usdPair = probeLastKnown(`${quoteCurrency}USD`);
  if (usdPair) return (usdPair.bid + usdPair.ask) / 2;

  const invertedPair = probeLastKnown(`USD${quoteCurrency}`);
  if (invertedPair) return 1 / ((invertedPair.bid + invertedPair.ask) / 2);

  return null;
}
