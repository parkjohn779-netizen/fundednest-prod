export interface FrequencyResult {
  flagged: boolean;
  tradesInWindow: number;
  windowMinutes: number;
  threshold: number;
}

/**
 * Flags abnormal trading frequency - far more opens in a short rolling
 * window than a discretionary human trader would place, suggesting
 * unauthorized bot/script abuse beyond what the account's EA policy allows.
 */
export function checkAbnormalFrequency(
  tradeTimestampsMs: number[],
  windowMinutes = 1,
  threshold = 20,
): FrequencyResult {
  if (tradeTimestampsMs.length === 0) {
    return { flagged: false, tradesInWindow: 0, windowMinutes, threshold };
  }

  const windowMs = windowMinutes * 60 * 1000;
  const sorted = [...tradeTimestampsMs].sort((a, b) => a - b);

  let maxInWindow = 0;
  let left = 0;

  for (let right = 0; right < sorted.length; right += 1) {
    while (sorted[right] - sorted[left] > windowMs) {
      left += 1;
    }
    maxInWindow = Math.max(maxInWindow, right - left + 1);
  }

  return { flagged: maxInWindow > threshold, tradesInWindow: maxInWindow, windowMinutes, threshold };
}
