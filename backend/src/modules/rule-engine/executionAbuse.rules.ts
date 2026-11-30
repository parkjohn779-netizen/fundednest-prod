export interface LatencyAbuseResult {
  violated: boolean;
  sampleCount: number;
  belowThresholdCount: number;
  thresholdMs: number;
}

/**
 * Flags a pattern (not a single instance) of orders executed suspiciously
 * fast relative to the quote tick they were priced against - a signature of
 * latency arbitrage against a stale/slow price feed.
 */
export function checkLatencyAbuse(
  recentLatenciesMs: number[],
  thresholdMs = 50,
  minViolationRatio = 0.6,
  minSamples = 10,
): LatencyAbuseResult {
  if (recentLatenciesMs.length < minSamples) {
    return { violated: false, sampleCount: recentLatenciesMs.length, belowThresholdCount: 0, thresholdMs };
  }

  const belowThresholdCount = recentLatenciesMs.filter((l) => l < thresholdMs).length;
  const ratio = belowThresholdCount / recentLatenciesMs.length;

  return {
    violated: ratio >= minViolationRatio,
    sampleCount: recentLatenciesMs.length,
    belowThresholdCount,
    thresholdMs,
  };
}

export interface TickManipulationResult {
  violated: boolean;
  rapidRoundTrips: number;
  threshold: number;
}

/**
 * Detects repeated open->close round trips within a single tick window
 * (sub-second), a common tick-scalping/manipulation exploit against
 * simulated or slow-updating feeds.
 */
export function checkTickManipulation(
  holdDurationsMs: number[],
  maxDurationMs = 800,
  minOccurrences = 8,
): TickManipulationResult {
  const rapidRoundTrips = holdDurationsMs.filter((d) => d <= maxDurationMs).length;

  return {
    violated: rapidRoundTrips >= minOccurrences,
    rapidRoundTrips,
    threshold: minOccurrences,
  };
}
