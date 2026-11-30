import { MarketDataProvider, Quote, HistoricalBar, HistoryTierMinutes } from './types';
import { getSymbolSpec } from './symbols';
import { isMarketOpenForCategory } from './marketHours';

const TICK_INTERVAL_MS = 700;
const HISTORY_BARS = 500;

/**
 * Upper bound on how far back the generator will step looking for open
 * buckets. Without it, a market-hours definition that never returns true
 * would spin forever instead of returning a short series.
 *
 * 50x the bar count clears a weekend at any tier: the longest gap is the
 * forex close (Friday 21:00 to Sunday 22:00 UTC, ~3,060 minutes), and even
 * at the 1-minute tier that is well inside 500 x 50 steps.
 */
const MAX_HISTORY_STEPS = HISTORY_BARS * 50;

/**
 * Deterministic-enough random walk seeded from each symbol's configured
 * daily volatility, used as the default feed so the whole platform (charts,
 * terminal, rule engine) works out of the box with zero external API keys.
 */
export class MockMarketDataProvider implements MarketDataProvider {
  private prices = new Map<string, number>();
  private quotes = new Map<string, Quote>();
  private handlers: Array<(quote: Quote) => void> = [];
  private timer: NodeJS.Timeout | null = null;

  async start(symbols: string[]): Promise<void> {
    for (const symbol of symbols) {
      const spec = getSymbolSpec(symbol);
      this.prices.set(symbol, spec.basePrice);
    }

    this.timer = setInterval(() => this.tick(symbols), TICK_INTERVAL_MS);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  getQuote(symbol: string): Quote | undefined {
    return this.quotes.get(symbol);
  }

  onQuote(handler: (quote: Quote) => void): void {
    this.handlers.push(handler);
  }

  /**
   * Synthetic history ending at the current base price, generated as a
   * reverse random walk at the requested tier. Without this the chart is a
   * single live candle on a blank pane whenever the mock feed is active
   * (local dev, or production fallback).
   */
  async getHistoricalBars(symbol: string, resolutionMinutes: HistoryTierMinutes = 1): Promise<HistoricalBar[]> {
    const spec = getSymbolSpec(symbol);
    const endPrice = this.prices.get(symbol) ?? spec.basePrice;
    const barSeconds = resolutionMinutes * 60;
    const barVolatility = (spec.dailyVolatilityPercent / 100 / Math.sqrt((24 * 60 * 60) / barSeconds)) * endPrice;

    let bucket = Math.floor(Date.now() / 1000 / barSeconds) * barSeconds;
    const bars: HistoricalBar[] = [];
    let close = endPrice;

    // Walk backwards through TRADING time, not wall-clock time, emitting a
    // bar only for buckets when the market was actually open.
    //
    // This used to step back by a fixed interval regardless, which produced
    // bars inside closed sessions - and the aggregator correctly drops
    // those, because a real provider never returns them. The failure was
    // total rather than partial at the 1-minute tier: 500 one-minute bars
    // span about eight hours, so any time the market had been shut that
    // long (every weekend) the entire series was discarded and the intraday
    // chart rendered empty. The 15-minute and daily charts looked fine,
    // because their series reach back far enough to include open sessions,
    // which is what made this look like a chart bug rather than a feed one.
    let steps = 0;
    while (bars.length < HISTORY_BARS && steps < MAX_HISTORY_STEPS) {
      steps += 1;
      const at = new Date(bucket * 1000);
      const bucketStart = bucket;
      bucket -= barSeconds;

      if (!isMarketOpenForCategory(spec.category, at)) continue;

      const open = Math.max(close * 0.5, close - (Math.random() - 0.5) * 2 * barVolatility);
      const wick = barVolatility * Math.random();

      // Round open/close FIRST, then derive the extremes from the rounded
      // values. Deriving them from the unrounded ones and rounding after
      // can push `high` a hair below `open` (or `low` above it) when the
      // wick is near zero, which fails the aggregator's high >= open check
      // and silently drops the bar.
      const roundedOpen = Number(open.toFixed(5));
      const roundedClose = Number(close.toFixed(5));
      bars.push({
        time: bucketStart,
        open: roundedOpen,
        high: Number((Math.max(roundedOpen, roundedClose) + wick).toFixed(5)),
        low: Number((Math.min(roundedOpen, roundedClose) - wick).toFixed(5)),
        close: roundedClose,
      });
      close = open;
    }

    return bars.reverse();
  }

  private tick(symbols: string[]): void {
    const now = Date.now();

    for (const symbol of symbols) {
      const spec = getSymbolSpec(symbol);
      const mid = this.prices.get(symbol) ?? spec.basePrice;

      // Per-tick std dev derived from the daily volatility, scaled down for
      // a ~700ms step (annualized-style random walk, floored to stay positive).
      const stepVolatility = (spec.dailyVolatilityPercent / 100 / Math.sqrt(24 * 60 * 60 * 1000 / TICK_INTERVAL_MS)) * mid;
      const drift = (Math.random() - 0.5) * 2 * stepVolatility;
      const nextMid = Math.max(mid * 0.5, mid + drift);
      this.prices.set(symbol, nextMid);

      const spread = spec.pipSize * spec.spreadPips;
      const quote: Quote = {
        symbol,
        bid: Number((nextMid - spread / 2).toFixed(5)),
        ask: Number((nextMid + spread / 2).toFixed(5)),
        timestamp: now,
      };

      this.quotes.set(symbol, quote);
      this.handlers.forEach((h) => h(quote));
    }
  }
}
