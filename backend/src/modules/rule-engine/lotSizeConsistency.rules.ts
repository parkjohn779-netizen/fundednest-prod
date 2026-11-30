export interface LotSizeConsistencyResult {
  violated: boolean;
  averageLotSize: number;
  maxObservedLotSize: number;
  allowedMultiple: number;
}

/**
 * Flags accounts that spike lot size far above their own trading average to
 * game a single large trade toward the profit target, then revert to small
 * size. Anything beyond `allowedMultiple` x the trailing average is flagged.
 */
export function checkLotSizeConsistency(
  lotSizes: number[],
  newLotSize: number,
  allowedMultiple = 3,
): LotSizeConsistencyResult {
  if (lotSizes.length === 0) {
    return { violated: false, averageLotSize: newLotSize, maxObservedLotSize: newLotSize, allowedMultiple };
  }

  const averageLotSize = lotSizes.reduce((sum, l) => sum + l, 0) / lotSizes.length;
  const maxObservedLotSize = Math.max(...lotSizes, newLotSize);

  return {
    violated: averageLotSize > 0 && newLotSize > averageLotSize * allowedMultiple,
    averageLotSize,
    maxObservedLotSize,
    allowedMultiple,
  };
}
