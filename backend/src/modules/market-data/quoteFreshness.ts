import { getSymbolSpec } from './symbols';

/**
 * Quote-staleness thresholds, kept in their own leaf module so that both the
 * legacy market-data service and the PriceAuthority can share ONE definition
 * of "too old to trade on".
 *
 * This lives here rather than in marketData.service because the authority is
 * constructed inside that service - importing the constants back out of it
 * would form a cycle, and the module that lost the race would see them as
 * `undefined`. A silently-undefined staleness threshold is the worst possible
 * failure mode here: every comparison against it becomes false, so genuinely
 * dead prices would read as tradeable. marketData.service re-exports these so
 * existing importers are unaffected.
 */

/** Above this age a quote is treated as dead, not just "last known" - trading/PnL code must refuse to act on it. */
export const MAX_QUOTE_AGE_MS = 15_000;

/**
 * Crypto pairs genuinely tick far less often than forex on Twelve Data's
 * feed - live production sampling of ETHUSD/SOLUSD showed their price
 * legitimately unchanged for ~38-40s at a stretch (not a stale/dead feed,
 * just infrequent trades on those pairs at the source). Gating them on the
 * same 15s window as forex made every order/close on those symbols a coin
 * flip depending on exactly when the trader clicked. This threshold gives
 * roughly 2x headroom over the observed worst case.
 */
export const MAX_QUOTE_AGE_MS_CRYPTO = 90_000;

export function maxQuoteAgeMsFor(symbol: string): number {
  try {
    return getSymbolSpec(symbol).category === 'crypto' ? MAX_QUOTE_AGE_MS_CRYPTO : MAX_QUOTE_AGE_MS;
  } catch {
    // Unknown symbol: use the tighter forex window rather than the generous
    // crypto one, so an unrecognised instrument fails toward refusing to
    // trade rather than toward trading on a minute-old price.
    return MAX_QUOTE_AGE_MS;
  }
}

/** Shared by getFreshQuote and the admin /status endpoint so "stale" means the same thing everywhere. */
export function isQuoteStale(symbol: string, timestampMs: number, now = Date.now()): boolean {
  return now - timestampMs > maxQuoteAgeMsFor(symbol);
}
