import { z } from 'zod';

// `resolution` stays a loose string, not a bounded/coerced number -
// parseResolutionToMinutes (candleAggregator.ts) already has a deliberate,
// tested "default to 1 minute" fallback for garbage input, which is an
// existing, intentional contract, not a bug. `limit`/`to` have no such
// fallback: an unvalidated `limit=abc` currently makes
// Array.prototype.slice(-NaN) return the *entire* stored series (up to
// 10,000 bars) instead of erroring or using a sane default - that's the
// actual gap this schema closes.
export const getCandlesSchema = z.object({
  body: z.object({}).optional(),
  query: z.object({
    // 5000 matches Twelve Data's own per-request historical cap
    // (HISTORY_OUTPUT_SIZE in twelveDataProvider.ts) - not a memory-safety
    // requirement (the in-memory series is already bounded by
    // MAX_BARS_BY_TIER regardless of what's requested), just proportionate
    // defense against one client requesting an oversized payload repeatedly.
    limit: z.coerce.number().int().positive().max(5000).optional(),
    to: z.coerce.number().int().positive().optional(),
    resolution: z.string().optional(),
  }),
  params: z.object({ symbol: z.string().min(1) }),
});
