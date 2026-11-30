/**
 * Mirrors MAX_QUOTE_AGE_MS / MAX_QUOTE_AGE_MS_CRYPTO
 * (backend/src/modules/market-data/marketData.service.ts) so the terminal's
 * "is this price actually live" indicator agrees with what the backend
 * itself treats as stale (isQuoteStale, used by both trading execution and
 * the admin status endpoint). Crypto pairs legitimately tick far less often
 * than forex - see the backend constant's own comment - so they get a much
 * longer allowance instead of flagging a healthy crypto feed as stale.
 */
const MAX_QUOTE_AGE_MS = 15_000;
const MAX_QUOTE_AGE_MS_CRYPTO = 90_000;

export function isQuoteStale(category: "forex" | "metal" | "crypto", timestampMs: number): boolean {
  const maxAgeMs = category === "crypto" ? MAX_QUOTE_AGE_MS_CRYPTO : MAX_QUOTE_AGE_MS;
  return Date.now() - timestampMs > maxAgeMs;
}
