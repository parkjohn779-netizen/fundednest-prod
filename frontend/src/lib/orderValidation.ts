/**
 * Mirrors the backend's assertValidStopLossTakeProfit (orderValidation.util.ts)
 * so the trader gets the same directional-sanity feedback before submitting,
 * not just after a round-trip server rejection.
 */
export function stopLossTakeProfitError(side: "buy" | "sell", referencePrice: number, stopLoss?: number, takeProfit?: number): string | null {
  if (stopLoss !== undefined) {
    const invalid = side === "buy" ? stopLoss >= referencePrice : stopLoss <= referencePrice;
    if (invalid) return `Stop loss must be ${side === "buy" ? "below" : "above"} the entry/current price for a ${side} position`;
  }
  if (takeProfit !== undefined) {
    const invalid = side === "buy" ? takeProfit <= referencePrice : takeProfit >= referencePrice;
    if (invalid) return `Take profit must be ${side === "buy" ? "above" : "below"} the entry/current price for a ${side} position`;
  }
  return null;
}
