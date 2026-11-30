import { Quote } from './types';

/**
 * Per-symbol tick telemetry from ARRIVAL times. Honest scope note: neither
 * current upstream exposes a usable per-tick provider timestamp (Binance
 * bookTicker events carry none; Twelve Data's are minute-aligned for FX),
 * so provider-side delay cannot be measured truthfully from here - what
 * this measures instead is what actually reveals feed problems in
 * practice:
 *
 * - inter-arrival gap percentiles per symbol (a coarse/slow upstream shows
 *   up as multi-second p95s),
 * - repeated-price ratio (ticks arriving with an unchanged price - the
 *   "frozen gold quote" pattern found in the 2026-08 audit),
 * - ticks/min and last-tick age.
 *
 * Everything downstream of arrival is in-process (normalize -> cache ->
 * socket broadcast happens synchronously on the same tick, sub-ms), so
 * arrival cadence IS the platform's data freshness story end-to-end;
 * client-receive telemetry would need frontend instrumentation and is out
 * of scope here.
 */

const MAX_GAP_SAMPLES = 300;
const MAX_REPEAT_SAMPLES = 300;
const TICKS_PER_MIN_WINDOW_MS = 60_000;

interface SymbolState {
  lastTickAt: number;
  lastBid: number;
  lastAsk: number;
  gaps: number[];
  gapIdx: number;
  repeats: number[];
  repeatIdx: number;
  tickTimes: number[];
}

export interface SymbolTickTelemetry {
  symbol: string;
  lastTickAgoMs: number;
  ticksPerMin: number;
  gapP50Ms: number | null;
  gapP95Ms: number | null;
  gapP99Ms: number | null;
  /** Share (0-100) of recent ticks whose bid AND ask were identical to the previous tick. */
  repeatedPricePct: number | null;
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

class TickTelemetry {
  private bySymbol = new Map<string, SymbolState>();

  record(quote: Quote): void {
    const now = quote.timestamp;
    let s = this.bySymbol.get(quote.symbol);
    if (!s) {
      s = { lastTickAt: now, lastBid: quote.bid, lastAsk: quote.ask, gaps: [], gapIdx: 0, repeats: [], repeatIdx: 0, tickTimes: [now] };
      this.bySymbol.set(quote.symbol, s);
      return;
    }

    const gap = now - s.lastTickAt;
    if (gap >= 0) {
      if (s.gaps.length < MAX_GAP_SAMPLES) s.gaps.push(gap);
      else {
        s.gaps[s.gapIdx] = gap;
        s.gapIdx = (s.gapIdx + 1) % MAX_GAP_SAMPLES;
      }
    }

    const repeated = quote.bid === s.lastBid && quote.ask === s.lastAsk ? 1 : 0;
    if (s.repeats.length < MAX_REPEAT_SAMPLES) s.repeats.push(repeated);
    else {
      s.repeats[s.repeatIdx] = repeated;
      s.repeatIdx = (s.repeatIdx + 1) % MAX_REPEAT_SAMPLES;
    }

    s.tickTimes.push(now);
    // Drop entries older than the ticks/min window - bounded regardless of
    // tick rate because everything older is trimmed on each record.
    const cutoff = now - TICKS_PER_MIN_WINDOW_MS;
    while (s.tickTimes.length && s.tickTimes[0] < cutoff) s.tickTimes.shift();

    s.lastTickAt = now;
    s.lastBid = quote.bid;
    s.lastAsk = quote.ask;
  }

  snapshot(now: number = Date.now()): SymbolTickTelemetry[] {
    const out: SymbolTickTelemetry[] = [];
    for (const [symbol, s] of this.bySymbol) {
      const sortedGaps = [...s.gaps].sort((a, b) => a - b);
      const cutoff = now - TICKS_PER_MIN_WINDOW_MS;
      out.push({
        symbol,
        lastTickAgoMs: now - s.lastTickAt,
        ticksPerMin: s.tickTimes.filter((t) => t >= cutoff).length,
        gapP50Ms: sortedGaps.length ? percentile(sortedGaps, 50) : null,
        gapP95Ms: sortedGaps.length ? percentile(sortedGaps, 95) : null,
        gapP99Ms: sortedGaps.length ? percentile(sortedGaps, 99) : null,
        repeatedPricePct: s.repeats.length ? Math.round((s.repeats.reduce((a, b) => a + b, 0) / s.repeats.length) * 1000) / 10 : null,
      });
    }
    return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
  }

  /** Test hook. */
  reset(): void {
    this.bySymbol.clear();
  }
}

export const tickTelemetry = new TickTelemetry();
