import { Quote, HistoryTierMinutes } from './types';
import { getSymbolSpec } from './symbols';
import { isMarketOpenForCategory } from './marketHours';
import { logger } from '../../config/logger';

export interface Candle {
  time: number; // unix seconds, bucket start
  open: number;
  high: number;
  low: number;
  close: number;
}

/**
 * Guards a bar before it can enter the candle store or the database -
 * mirrors the finite-value check the live-tick path already applies
 * (onQuote below) but for historical bars, which previously had no
 * equivalent guard: a malformed/partial provider response could otherwise
 * flow straight through seedHistory and silently corrupt chart
 * history, including in the database, where it would keep re-entering the
 * in-memory series on every future restart.
 */
export function isValidCandle(bar: Candle): boolean {
  return (
    Number.isFinite(bar.time) &&
    bar.time > 0 &&
    Number.isFinite(bar.open) &&
    Number.isFinite(bar.high) &&
    Number.isFinite(bar.low) &&
    Number.isFinite(bar.close) &&
    bar.open > 0 &&
    bar.high > 0 &&
    bar.low > 0 &&
    bar.close > 0 &&
    bar.high >= bar.low &&
    bar.high >= bar.open &&
    bar.high >= bar.close &&
    bar.low <= bar.open &&
    bar.low <= bar.close
  );
}

/**
 * Per-tier cap on stored bars per symbol. A single flat 20,000 across every
 * tier was safe in isolation but never accounted for it being *per symbol*
 * across all 31 tracked symbols at once: at the 1-minute granularity that's
 * up to 20,000 * 31 ~= 620k live objects in memory simultaneously (one bar
 * per symbol per minute, continuously, is realistic for 24/7 crypto and
 * near-24/5 forex) - in production this actually happened and OOM-crashed
 * the container. At the time the real fix was bounding the hydration query
 * that read the whole persisted history back on boot; that store is gone
 * now, so the only thing that can grow unbounded is this in-memory series
 * and this cap is once again the thing holding it - as well as deciding how
 * much scrollback the chart offers. With that real fix in place and the backend now on 2G memory
 * (double what it had during the incident, and no longer sharing the host
 * with a self-hosted database), the 1-minute tier's budget was raised from
 * 4,000 (~2.8 days) to 10,000 (~7 days) - measured well under 500MB at
 * worst-case hydration load, comfortable under the 1536MB heap ceiling.
 * Hourly/daily stay as they were; their per-symbol volume was never the
 * constraint.
 */
const MAX_BARS_BY_TIER: Record<HistoryTierMinutes, number> = {
  1: 10_000, // ~6.9 days at 1min
  60: 8_000, // ~333 days at 1h
  1440: 20_000, // ~54 years at 1D
};

export function maxBarsFor(tierMinutes: number): number {
  return MAX_BARS_BY_TIER[tierMinutes as HistoryTierMinutes] ?? MAX_BARS_BY_TIER[1];
}

/**
 * Once a symbol's series is at its cap, trimming the front by exactly 1 bar
 * on every single new bar is an O(n) array copy paid every time - and worse,
 * new bars close on the same wall-clock boundary for every symbol (all
 * 1-minute bars roll over at :00 of every minute), so in steady state this
 * was a synchronized O(cap) x 31-symbols burst of work on the event loop
 * once a minute, right as that minute's ticks are also trying to broadcast.
 * Letting the array overshoot the cap by this many bars before trimming
 * back down in one batched splice() turns that into an O(n) cost paid once
 * every TRIM_BATCH bars instead of every single one - the same total work,
 * amortized instead of synchronized. The bounded overshoot (max +500 bars
 * per symbol per tier) is negligible next to the container's memory budget.
 */
export const TRIM_BATCH = 500;

/** Native storage tiers. A requested resolution is served from the largest tier that divides it evenly, so 5/15/30m resample the 1-minute series while 4H resamples hourly and 1D+ reads daily bars directly. */
export const HISTORY_TIERS: HistoryTierMinutes[] = [1, 60, 1440];

// Resolutions the chart can request, expressed in minutes ("D" == 1440).
export const SUPPORTED_RESOLUTION_MINUTES = [1, 5, 15, 30, 60, 240, 1440] as const;
export type SupportedResolutionMinutes = (typeof SUPPORTED_RESOLUTION_MINUTES)[number];

export function parseResolutionToMinutes(resolution: string): number {
  if (resolution === 'D' || resolution === '1D') return 1440;
  if (resolution.endsWith('D')) return Number(resolution.slice(0, -1)) * 1440;
  if (resolution.endsWith('W')) return Number(resolution.slice(0, -1)) * 1440 * 7;
  const asNumber = Number(resolution);
  return Number.isFinite(asNumber) && asNumber > 0 ? asNumber : 1;
}

function resampleBars(sourceBars: Candle[], sourceMinutes: number, targetMinutes: number): Candle[] {
  if (targetMinutes <= sourceMinutes) return sourceBars;

  const bucketSeconds = targetMinutes * 60;
  const resampled: Candle[] = [];

  for (const bar of sourceBars) {
    const bucketTime = Math.floor(bar.time / bucketSeconds) * bucketSeconds;
    const last = resampled[resampled.length - 1];

    if (last && last.time === bucketTime) {
      last.high = Math.max(last.high, bar.high);
      last.low = Math.min(last.low, bar.low);
      last.close = bar.close;
    } else {
      resampled.push({ time: bucketTime, open: bar.open, high: bar.high, low: bar.low, close: bar.close });
    }
  }

  return resampled;
}

/**
 * In-memory OHLC bar builder fed by the live quote stream. Stores three
 * native tiers (1-minute, hourly, daily), each updated on every tick and
 * seedable from a real provider's historical endpoint - this is the backend
 * half of the TradingView Advanced Charts datafeed adapter. Serving a
 * requested resolution from the coarsest compatible tier is what lets a 1D
 * chart show months of history while the 1-minute buffer only holds days.
 */
class CandleAggregator {
  /** tier minutes -> symbol -> chronological bars */
  private tiers = new Map<number, Map<string, Candle[]>>(HISTORY_TIERS.map((t) => [t, new Map<string, Candle[]>()]));
  /** (tierMinutes, symbol) pairs touched since the last persistence flush - keyed as "tier:symbol" since Map can't key on a tuple. */

  onQuote(quote: Quote): void {
    if (!Number.isFinite(quote.bid) || !Number.isFinite(quote.ask)) {
      logger.warn({ symbol: quote.symbol, bid: quote.bid, ask: quote.ask }, 'Dropping non-finite quote before it reaches the candle series');
      return;
    }

    // Charts plot the BID, not the mid.
    //
    // Two reasons, both about the chart telling the truth about execution:
    //
    //  - It is what the trader is shown elsewhere. The terminal's ticker
    //    displays bid and ask; a mid-based chart sits permanently half a
    //    spread from both, so the chart and the quote never agree and the
    //    platform looks broken. On gold that gap is 0.125 at a 25-pip
    //    synthetic spread - large enough to notice on every tick.
    //  - It is where stops actually fire. positionMonitor evaluates a buy's
    //    stop-loss and take-profit against bid. A trader placing a stop by
    //    eye on a mid chart was aiming half a spread away from the level
    //    that would really trigger it.
    //
    // Bid is also the MT4/MT5 convention, so a trader arriving from any
    // other platform sees what they expect.
    const chartPrice = quote.bid;

    for (const tierMinutes of HISTORY_TIERS) {
      const bucketSeconds = tierMinutes * 60;
      const bucketTime = Math.floor(quote.timestamp / 1000 / bucketSeconds) * bucketSeconds;

      const tier = this.tiers.get(tierMinutes)!;
      const series = tier.get(quote.symbol) ?? [];
      const last = series[series.length - 1];

      if (last && bucketTime < last.time) {
        // A tick arriving out of order (e.g. two overlapping poll requests
        // resolving out of send-order) must not be appended as a new bar
        // after `last` - that would both corrupt the current bar (missing
        // this tick's contribution to high/low) and break the chronological
        // ordering every downstream consumer (resampling, getBars) assumes.
        // Dropping it is safe: it's a single missed data point, not silent
        // corruption of the whole series.
        logger.debug({ symbol: quote.symbol, bucketTime, lastBarTime: last.time }, 'Dropping out-of-order tick for candle aggregation');
        continue;
      }

      if (last && last.time === bucketTime) {
        last.high = Math.max(last.high, chartPrice);
        last.low = Math.min(last.low, chartPrice);
        last.close = chartPrice;
      } else {
        series.push({ time: bucketTime, open: chartPrice, high: chartPrice, low: chartPrice, close: chartPrice });
        const cap = maxBarsFor(tierMinutes);
        if (series.length > cap + TRIM_BATCH) series.splice(0, series.length - cap);
        tier.set(quote.symbol, series);
      }

    }
  }

  /**
   * Merges externally-sourced historical bars ahead of the live-built series
   * for the given tier, without duplicating overlapping buckets (live-built
   * buckets win). Called both by the live provider's seed sweep and by
   * the provider's history sweep on every boot - filtering invalid bars
   * here, and not only at the provider boundary, means a malformed bar from
   * a wobbling upstream never reaches the series the chart reads.
   */
  seedHistory(symbol: string, historicalBars: Candle[], tierMinutes: HistoryTierMinutes = 1): void {
    // Runs against every provider response on every boot. Since nothing is
    // persisted any more, a bad bar can no longer outlive the process that
    // accepted it - but it can still reach the chart within that process,
    // which is what this gate is for.
    const category = getSymbolSpec(symbol).category;
    const validBars = historicalBars.filter((b) => isValidCandle(b) && isMarketOpenForCategory(category, new Date(b.time * 1000)));
    if (validBars.length < historicalBars.length) {
      logger.warn(
        { symbol, tierMinutes, dropped: historicalBars.length - validBars.length },
        'Dropped invalid or closed-market historical bars before seeding the candle series',
      );
    }

    const tier = this.tiers.get(tierMinutes)!;
    const existing = tier.get(symbol) ?? [];
    const existingTimes = new Set(existing.map((b) => b.time));
    const merged = [...validBars.filter((b) => !existingTimes.has(b.time)), ...existing];
    merged.sort((a, b) => a.time - b.time);
    tier.set(symbol, merged.slice(-maxBarsFor(tierMinutes)));
  }

  /** The coarsest stored tier that divides the requested resolution evenly and actually has data for the symbol - falls back toward the 1-minute tier so providers without deep history still serve every resolution. */
  private sourceTierFor(symbol: string, resolutionMinutes: number): number {
    for (let i = HISTORY_TIERS.length - 1; i >= 0; i--) {
      const tierMinutes = HISTORY_TIERS[i];
      if (resolutionMinutes >= tierMinutes && resolutionMinutes % tierMinutes === 0 && (this.tiers.get(tierMinutes)!.get(symbol)?.length ?? 0) > 0) {
        return tierMinutes;
      }
    }
    return 1;
  }

  /**
   * `to` (unix seconds, NOT inclusive - matches TradingView's own
   * PeriodParams.to contract, datafeed-api.d.ts) lets a chart page backward
   * through history instead of always getting the latest N bars - without
   * it, a chart can never see anything older than whatever the first
   * request happened to return, even though up to maxBarsFor(tier) of real
   * history exists here. This has exactly one caller (the TradingView
   * datafeed's getBars), so the exclusive-`to` semantics apply uniformly
   * with no other consumer to break.
   */
  getBars(symbol: string, resolutionMinutes = 1, limit = 300, to?: number): Candle[] {
    const sourceMinutes = this.sourceTierFor(symbol, resolutionMinutes);
    const sourceSeries = this.tiers.get(sourceMinutes)!.get(symbol) ?? [];
    const resampled = resampleBars(sourceSeries, sourceMinutes, resolutionMinutes);
    const inRange = to !== undefined ? resampled.filter((b) => b.time < to) : resampled;
    return inRange.slice(-limit);
  }
}

export const candleAggregator = new CandleAggregator();
