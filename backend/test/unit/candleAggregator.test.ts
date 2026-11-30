import { describe, expect, it, beforeEach } from 'vitest';
import { candleAggregator, parseResolutionToMinutes, maxBarsFor, TRIM_BATCH, isValidCandle, Candle } from '../../src/modules/market-data/candleAggregator';

describe('parseResolutionToMinutes', () => {
  it('parses plain minute strings', () => {
    expect(parseResolutionToMinutes('1')).toBe(1);
    expect(parseResolutionToMinutes('15')).toBe(15);
    expect(parseResolutionToMinutes('240')).toBe(240);
  });

  it('parses daily resolution formats', () => {
    expect(parseResolutionToMinutes('D')).toBe(1440);
    expect(parseResolutionToMinutes('1D')).toBe(1440);
    expect(parseResolutionToMinutes('2D')).toBe(2880);
  });

  it('parses weekly resolution', () => {
    expect(parseResolutionToMinutes('1W')).toBe(1440 * 7);
  });

  it('defaults to 1 minute for garbage input', () => {
    expect(parseResolutionToMinutes('garbage')).toBe(1);
  });
});

describe('candleAggregator resampling', () => {
  beforeEach(() => {
    // Each test uses a distinct symbol name to avoid cross-test bleed since
    // the aggregator is a module-level singleton.
  });

  // Bars are built from the BID (see candleAggregator.onQuote), so the value
  // these tests pass is the bid and the ask is offset above it. Previously
  // this helper passed a mid and the aggregator averaged back to it, which
  // meant the tests could not have detected which side the chart plotted.
  function feedQuote(symbol: string, timestampMs: number, bid: number) {
    candleAggregator.onQuote({ symbol, bid, ask: bid + 0.0002, timestamp: timestampMs });
  }

  it('builds 1-minute bars from ticks within the same minute bucket', () => {
    const symbol = 'TEST_1MIN';
    const base = Date.UTC(2026, 0, 1, 0, 0, 0);
    feedQuote(symbol, base, 100);
    feedQuote(symbol, base + 10_000, 101);
    feedQuote(symbol, base + 20_000, 99);
    feedQuote(symbol, base + 30_000, 100.5);

    const bars = candleAggregator.getBars(symbol, 1);
    expect(bars).toHaveLength(1);
    expect(bars[0].open).toBe(100);
    expect(bars[0].high).toBe(101);
    expect(bars[0].low).toBe(99);
    expect(bars[0].close).toBe(100.5);
  });

  it('resamples multiple 1-minute bars into a 5-minute bar', () => {
    const symbol = 'TEST_5MIN';
    const base = Date.UTC(2026, 0, 1, 0, 0, 0);
    // 5 ticks, one per minute, within the same 5-minute bucket [0,5)
    for (let i = 0; i < 5; i++) {
      feedQuote(symbol, base + i * 60_000, 100 + i);
    }

    const oneMin = candleAggregator.getBars(symbol, 1);
    expect(oneMin).toHaveLength(5);

    const fiveMin = candleAggregator.getBars(symbol, 5);
    expect(fiveMin).toHaveLength(1);
    expect(fiveMin[0].open).toBe(100);
    expect(fiveMin[0].close).toBe(104);
    expect(fiveMin[0].high).toBe(104);
    expect(fiveMin[0].low).toBe(100);
  });

  it('keeps separate buckets for ticks in different 5-minute windows', () => {
    const symbol = 'TEST_5MIN_SPLIT';
    const base = Date.UTC(2026, 0, 1, 0, 0, 0);
    feedQuote(symbol, base, 100); // bucket 0
    feedQuote(symbol, base + 6 * 60_000, 105); // bucket 1 (minute 6, falls in [5,10))

    const fiveMin = candleAggregator.getBars(symbol, 5);
    expect(fiveMin).toHaveLength(2);
    expect(fiveMin[0].close).toBe(100);
    expect(fiveMin[1].close).toBe(105);
  });

  it('seedHistory merges historical bars without duplicating existing buckets', () => {
    const symbol = 'EURUSD';
    const base = Date.UTC(2026, 0, 1, 0, 5, 0);
    feedQuote(symbol, base, 100);

    candleAggregator.seedHistory(symbol, [
      { time: Math.floor(base / 1000 / 60) * 60 - 60, open: 90, high: 91, low: 89, close: 90.5 },
      { time: Math.floor(base / 1000 / 60) * 60, open: 999, high: 999, low: 999, close: 999 }, // duplicate bucket, should be ignored
    ]);

    const bars = candleAggregator.getBars(symbol, 1, 10);
    expect(bars).toHaveLength(2);
    expect(bars[0].close).toBe(90.5);
    expect(bars[1].close).toBe(100); // live tick wins over duplicate seed bucket
  });

  it('drops invalid bars from seedHistory instead of letting them corrupt the series', () => {
    const symbol = 'GBPUSD';
    const base = Math.floor(Date.UTC(2026, 0, 1, 0, 0, 0) / 1000 / 60) * 60;

    candleAggregator.seedHistory(symbol, [
      { time: base - 120, open: 90, high: 91, low: 89, close: 90.5 }, // valid
      { time: base - 60, open: NaN, high: 91, low: 89, close: 90.5 }, // invalid: NaN open
      { time: base, open: 90, high: 89, low: 91, close: 90.5 }, // invalid: high < low
    ]);

    const bars = candleAggregator.getBars(symbol, 1, 10);
    expect(bars).toHaveLength(1);
    expect(bars[0].close).toBe(90.5);
    expect(bars[0].time).toBe(base - 120);
  });

  it('excludes a bar exactly at the `to` boundary (not inclusive, per TradingView\'s PeriodParams.to contract)', () => {
    const symbol = 'TEST_TO_BOUNDARY';
    const base = Date.UTC(2026, 0, 1, 0, 0, 0);
    feedQuote(symbol, base, 100); // bar 1
    feedQuote(symbol, base + 60_000, 101); // bar 2
    feedQuote(symbol, base + 120_000, 102); // bar 3

    const secondBarTime = Math.floor(base / 1000) + 60;
    const bars = candleAggregator.getBars(symbol, 1, 10, secondBarTime);
    expect(bars).toHaveLength(1);
    expect(bars[0].close).toBe(100);
  });

  it('respects the limit parameter', () => {
    const symbol = 'TEST_LIMIT';
    const base = Date.UTC(2026, 0, 1, 0, 0, 0);
    for (let i = 0; i < 10; i++) {
      feedQuote(symbol, base + i * 60_000, 100 + i);
    }

    const bars = candleAggregator.getBars(symbol, 1, 3);
    expect(bars).toHaveLength(3);
    expect(bars[bars.length - 1].close).toBe(109);
  });

  it('caps the 1-minute series with an amortized batch trim instead of unbounded growth', () => {
    const symbol = 'TEST_TRIM';
    const base = Date.UTC(2026, 0, 1, 0, 0, 0);
    const cap = maxBarsFor(1);
    const overshoot = 50;
    const totalBars = cap + TRIM_BATCH + overshoot;

    for (let i = 0; i < totalBars; i++) {
      feedQuote(symbol, base + i * 60_000, 100 + i);
    }

    const bars = candleAggregator.getBars(symbol, 1, totalBars);
    // Never allowed to grow past cap + TRIM_BATCH (the trim threshold), and
    // never trimmed below cap - the whole point of batching is staying
    // within this window instead of pinned to exactly `cap`.
    expect(bars.length).toBeGreaterThanOrEqual(cap);
    expect(bars.length).toBeLessThanOrEqual(cap + TRIM_BATCH);
    // Oldest bars are the ones dropped - the most recent tick fed must
    // always survive.
    expect(bars[bars.length - 1].close).toBe(100 + totalBars - 1);
  });
});

describe('isValidCandle', () => {
  const goodBar: Candle = { time: 1_700_000_000, open: 100, high: 101, low: 99, close: 100.5 };

  it('accepts a normal bar', () => {
    expect(isValidCandle(goodBar)).toBe(true);
  });

  it('accepts a flat doji (open === high === low === close)', () => {
    expect(isValidCandle({ time: 1_700_000_000, open: 100, high: 100, low: 100, close: 100 })).toBe(true);
  });

  it('rejects non-finite values in any OHLC field', () => {
    expect(isValidCandle({ ...goodBar, open: NaN })).toBe(false);
    expect(isValidCandle({ ...goodBar, high: Infinity })).toBe(false);
    expect(isValidCandle({ ...goodBar, low: -Infinity })).toBe(false);
    expect(isValidCandle({ ...goodBar, close: NaN })).toBe(false);
    expect(isValidCandle({ ...goodBar, time: NaN })).toBe(false);
  });

  it('rejects zero or negative prices', () => {
    expect(isValidCandle({ ...goodBar, open: 0 })).toBe(false);
    expect(isValidCandle({ ...goodBar, close: -1 })).toBe(false);
  });

  it('rejects an inverted high/low', () => {
    expect(isValidCandle({ time: 1_700_000_000, open: 100, high: 99, low: 101, close: 100 })).toBe(false);
  });

  it('rejects high below open or close', () => {
    expect(isValidCandle({ time: 1_700_000_000, open: 105, high: 101, low: 99, close: 100 })).toBe(false);
    expect(isValidCandle({ time: 1_700_000_000, open: 100, high: 101, low: 99, close: 105 })).toBe(false);
  });

  it('rejects low above open or close', () => {
    expect(isValidCandle({ time: 1_700_000_000, open: 95, high: 101, low: 99, close: 100 })).toBe(false);
    expect(isValidCandle({ time: 1_700_000_000, open: 100, high: 101, low: 99, close: 95 })).toBe(false);
  });
});

describe('chart price basis', () => {
  // The chart must plot the same number the terminal's ticker shows as the
  // bid, and the same number a buy's stop-loss is evaluated against. A
  // mid-based chart sat permanently half a spread from both, which is what a
  // trader sees as "the chart and the price disagree".
  it('builds bars from the bid, not the mid', () => {
    const symbol = 'TEST_BID_BASIS';
    const base = Date.UTC(2026, 0, 2, 0, 0, 0);
    // A deliberately wide spread so bid, mid and ask are unmistakably apart.
    candleAggregator.onQuote({ symbol, bid: 4375.4, ask: 4375.65, timestamp: base });

    const [bar] = candleAggregator.getBars(symbol, 1);
    expect(bar.close).toBe(4375.4);
    expect(bar.close).not.toBe((4375.4 + 4375.65) / 2);
    expect(bar.close).not.toBe(4375.65);
  });

  it('tracks the bid through high and low, ignoring ask movement', () => {
    const symbol = 'TEST_BID_HL';
    const base = Date.UTC(2026, 0, 2, 1, 0, 0);
    candleAggregator.onQuote({ symbol, bid: 100, ask: 100.5, timestamp: base });
    candleAggregator.onQuote({ symbol, bid: 101, ask: 109, timestamp: base + 1_000 });
    candleAggregator.onQuote({ symbol, bid: 99, ask: 99.2, timestamp: base + 2_000 });

    const [bar] = candleAggregator.getBars(symbol, 1);
    expect(bar.open).toBe(100);
    // 109 was an ask excursion and must not appear as a chart high.
    expect(bar.high).toBe(101);
    expect(bar.low).toBe(99);
    expect(bar.close).toBe(99);
  });
});
