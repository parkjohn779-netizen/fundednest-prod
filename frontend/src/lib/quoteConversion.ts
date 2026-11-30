import { Quote } from "@/hooks/useQuotes";

/**
 * Mirrors the backend's getQuoteCurrencyToUsdRate
 * (backend/src/modules/trading/quoteConversion.ts) so client-side pip
 * value, margin, and live P/L estimates match what the server will
 * actually realize - including its `undefined`-on-unavailable contract:
 * no quote for a conversion pair returns `undefined`, not a guessed `1`
 * (a ~150x error for some currencies), so callers show nothing rather than
 * a wrong estimate.
 */
export function quoteCurrencyToUsdRate(symbol: string, quotes: Record<string, Quote>): number | undefined {
  if (symbol.endsWith("USD")) return 1;
  if (symbol.startsWith("USD")) {
    const q = quotes[symbol];
    return q ? 1 / ((q.bid + q.ask) / 2) : undefined;
  }
  const quoteCurrency = symbol.slice(3, 6);
  const usdPair = quotes[`${quoteCurrency}USD`];
  if (usdPair) return (usdPair.bid + usdPair.ask) / 2;
  const inverted = quotes[`USD${quoteCurrency}`];
  if (inverted) return 1 / ((inverted.bid + inverted.ask) / 2);
  return undefined;
}
