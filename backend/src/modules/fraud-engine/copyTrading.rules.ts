import { TradeSample } from './types';

export interface CorrelationResult {
  flagged: boolean;
  matchedCount: number;
  comparedCount: number;
  correlationRatio: number;
}

function countMatches(
  tradesA: TradeSample[],
  tradesB: TradeSample[],
  maxTimeDiffMs: number,
  requireLotMatch: boolean,
  lotTolerancePercent: number,
): number {
  const usedB = new Set<number>();
  let matches = 0;

  for (const a of tradesA) {
    const matchIndex = tradesB.findIndex((b, idx) => {
      if (usedB.has(idx)) return false;
      if (b.symbol !== a.symbol || b.side !== a.side) return false;
      if (Math.abs(a.openedAtMs - b.openedAtMs) > maxTimeDiffMs) return false;
      if (requireLotMatch) {
        const diffPercent = a.lotSize > 0 ? (Math.abs(a.lotSize - b.lotSize) / a.lotSize) * 100 : 100;
        if (diffPercent > lotTolerancePercent) return false;
      }
      return true;
    });

    if (matchIndex >= 0) {
      usedB.add(matchIndex);
      matches += 1;
    }
  }

  return matches;
}

/**
 * Copy trading: two accounts opening the same symbol+direction within a
 * tight time window far more often than chance, regardless of size.
 */
export function checkCopyTradingPattern(
  tradesA: TradeSample[],
  tradesB: TradeSample[],
  maxTimeDiffMs = 5000,
  minComparable = 5,
  flagRatio = 0.7,
): CorrelationResult {
  const comparedCount = Math.min(tradesA.length, tradesB.length);
  if (comparedCount < minComparable) {
    return { flagged: false, matchedCount: 0, comparedCount, correlationRatio: 0 };
  }

  const matchedCount = countMatches(tradesA, tradesB, maxTimeDiffMs, false, 100);
  const correlationRatio = matchedCount / comparedCount;

  return { flagged: correlationRatio >= flagRatio, matchedCount, comparedCount, correlationRatio };
}

/**
 * Identical trade pattern: stricter than copy-trading - also requires lot
 * sizes to match closely, indicating a mirrored/cloned strategy rather than
 * coincidental correlation (e.g. both following the same signal group).
 */
export function checkIdenticalTradePattern(
  tradesA: TradeSample[],
  tradesB: TradeSample[],
  maxTimeDiffMs = 2000,
  lotTolerancePercent = 5,
  minComparable = 5,
  flagRatio = 0.8,
): CorrelationResult {
  const comparedCount = Math.min(tradesA.length, tradesB.length);
  if (comparedCount < minComparable) {
    return { flagged: false, matchedCount: 0, comparedCount, correlationRatio: 0 };
  }

  const matchedCount = countMatches(tradesA, tradesB, maxTimeDiffMs, true, lotTolerancePercent);
  const correlationRatio = matchedCount / comparedCount;

  return { flagged: correlationRatio >= flagRatio, matchedCount, comparedCount, correlationRatio };
}
