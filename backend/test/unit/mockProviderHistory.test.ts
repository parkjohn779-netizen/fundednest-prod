import { describe, expect, it, afterEach, vi } from 'vitest';
import { MockMarketDataProvider } from '../../src/modules/market-data/mockProvider';
import { isValidCandle, HISTORY_TIERS } from '../../src/modules/market-data/candleAggregator';
import { isMarketOpenForCategory } from '../../src/modules/market-data/marketHours';
import { getSymbolSpec } from '../../src/modules/market-data/symbols';
import type { HistoryTierMinutes } from '../../src/modules/market-data/types';

/**
 * The mock feed's synthetic history has to survive the same gate a real
 * provider's bars go through.
 *
 * It did not. The generator stepped backwards through WALL-CLOCK time, so
 * it happily produced bars inside closed sessions — and the aggregator
 * correctly discards those, because a real provider never returns them.
 *
 * The failure was total rather than partial at the 1-minute tier: 500
 * one-minute bars span about eight hours, so any time the market had been
 * shut that long — every single weekend — the entire series was dropped and
 * the intraday chart rendered "No data here". The 15-minute and daily
 * charts looked fine, because their series reach back far enough to include
 * open sessions, which is exactly why this presented as a charting bug
 * rather than a feed one.
 *
 * Time is frozen inside the weekend window in most of these, because that
 * is the condition under which it broke and a test run on a Tuesday would
 * otherwise pass against the old code.
 */

// Saturday — the middle of the forex weekend, when every intraday bucket
// reaching back a few hours is closed.
const SATURDAY_NOON = new Date('2026-10-31T12:00:00.000Z');

function frozen(at: Date) {
  vi.useFakeTimers();
  vi.setSystemTime(at);
}

afterEach(() => {
  vi.useRealTimers();
});

async function barsFor(symbol: string, tier: HistoryTierMinutes) {
  const provider = new MockMarketDataProvider();
  return provider.getHistoricalBars!(symbol, tier);
}

function survivors(symbol: string, bars: { time: number }[]) {
  const category = getSymbolSpec(symbol).category;
  return bars.filter(
    (b) => isValidCandle(b as never) && isMarketOpenForCategory(category, new Date(b.time * 1000)),
  );
}

describe('Mock provider historical bars', () => {
  it('survives the aggregator gate on every tier, mid-weekend', async () => {
    frozen(SATURDAY_NOON);

    for (const tier of HISTORY_TIERS) {
      const bars = await barsFor('XAUUSD', tier);
      expect(bars.length, `tier ${tier} produced no bars`).toBeGreaterThan(0);

      const kept = survivors('XAUUSD', bars);
      // The specific regression: the 1-minute tier lost all 500 bars here.
      expect(kept.length, `tier ${tier} lost bars to the aggregator gate`).toBe(bars.length);
    }
  });

  it('emits no bar inside a closed session for forex', async () => {
    frozen(SATURDAY_NOON);

    const bars = await barsFor('EURUSD', 1);
    const closed = bars.filter((b) => !isMarketOpenForCategory('forex', new Date(b.time * 1000)));

    expect(closed).toHaveLength(0);
  });

  it('still reaches back far enough to fill an intraday chart', async () => {
    frozen(SATURDAY_NOON);

    // Skipping closed buckets must not mean returning a stub series: the
    // chart asks for a few hundred bars and an empty-looking chart is the
    // thing being fixed.
    const bars = await barsFor('XAUUSD', 1);
    expect(bars.length).toBeGreaterThanOrEqual(330);
  });

  it('returns bars in ascending time order with no duplicate buckets', async () => {
    frozen(SATURDAY_NOON);

    const bars = await barsFor('XAUUSD', 1);
    const times = bars.map((b) => b.time);

    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(times).size).toBe(times.length);
  });

  it('keeps every OHLC relationship intact after rounding', async () => {
    frozen(SATURDAY_NOON);

    // high/low used to be derived from unrounded open/close and rounded
    // afterwards, which can push `high` a hair below `open` when the wick is
    // near zero — and the aggregator drops a bar whose high is below its
    // open, silently.
    for (const tier of HISTORY_TIERS) {
      const bars = await barsFor('XAUUSD', tier);
      const broken = bars.filter((b) => !isValidCandle(b as never));
      expect(broken, `tier ${tier} produced invalid OHLC`).toHaveLength(0);
    }
  });

  it('ignores session hours for crypto, which trades continuously', async () => {
    frozen(SATURDAY_NOON);

    const bars = await barsFor('BTCUSD', 1);
    expect(bars.length).toBeGreaterThanOrEqual(330);

    // Consecutive minute buckets, with no weekend gap skipped.
    const gaps = bars.slice(1).map((b, i) => b.time - bars[i].time);
    expect(new Set(gaps)).toEqual(new Set([60]));
  });

  it('works on a weekday too, where the old code happened to pass', async () => {
    frozen(new Date('2026-10-28T12:00:00.000Z')); // Wednesday

    const bars = await barsFor('XAUUSD', 1);
    expect(survivors('XAUUSD', bars).length).toBe(bars.length);
  });
});
