export type SymbolCategory = "forex" | "metal" | "crypto";

/**
 * Heuristic fallback for when a symbol's server-defined spec (which carries
 * authoritative `priceDecimals`) isn't at hand. Matches MT4/MT5 conventions:
 * metals 2, JPY-quoted pairs 3, everything else 5.
 */
export function priceDecimals(symbol: string, category?: SymbolCategory): number {
  if (category === "metal" || category === "crypto" || symbol.startsWith("XAU") || symbol.startsWith("XAG")) return 2;
  if (symbol.endsWith("JPY")) return 3;
  return 5;
}

export function formatPrice(symbol: string, value: number, category?: SymbolCategory, decimals?: number): string {
  return value.toFixed(decimals ?? priceDecimals(symbol, category));
}
