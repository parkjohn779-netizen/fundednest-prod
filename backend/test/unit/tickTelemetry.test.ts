import { describe, expect, it, beforeEach } from 'vitest';
import { tickTelemetry } from '../../src/modules/market-data/tickTelemetry';

function tick(symbol: string, timestamp: number, bid: number, ask = bid + 0.0002) {
  tickTelemetry.record({ symbol, bid, ask, timestamp });
}

describe('tickTelemetry', () => {
  beforeEach(() => {
    tickTelemetry.reset();
  });

  it('computes inter-arrival gap percentiles per symbol', () => {
    const t0 = 1_000_000;
    // Gaps: 100ms x9, then one 2000ms outlier.
    for (let i = 0; i <= 9; i++) tick('EURUSD', t0 + i * 100, 1.14 + i * 0.0001);
    tick('EURUSD', t0 + 900 + 2000, 1.15);

    const [s] = tickTelemetry.snapshot(t0 + 2900);
    expect(s.symbol).toBe('EURUSD');
    expect(s.gapP50Ms).toBe(100);
    expect(s.gapP99Ms).toBe(2000);
  });

  it('reports the repeated-price ratio - ticks arriving with an unchanged price', () => {
    const t0 = 1_000_000;
    tick('XAUUSD', t0, 4391.81);
    // 4 repeats of the identical price, then one real change.
    for (let i = 1; i <= 4; i++) tick('XAUUSD', t0 + i * 1000, 4391.81);
    tick('XAUUSD', t0 + 5000, 4392.5);

    const [s] = tickTelemetry.snapshot(t0 + 5100);
    // 5 recorded comparisons: 4 repeats + 1 change = 80%.
    expect(s.repeatedPricePct).toBe(80);
  });

  it('counts ticks/min over a rolling window and reports last-tick age', () => {
    const t0 = 10_000_000;
    for (let i = 0; i < 30; i++) tick('BTCUSD', t0 + i * 1000, 63000 + i);

    const snap = tickTelemetry.snapshot(t0 + 29_000 + 500);
    const s = snap.find((x) => x.symbol === 'BTCUSD')!;
    expect(s.ticksPerMin).toBe(30);
    expect(s.lastTickAgoMs).toBe(500);
  });

  it('keeps symbols independent', () => {
    tick('EURUSD', 1000, 1.14);
    tick('EURUSD', 1100, 1.14);
    tick('XAUUSD', 1000, 4391);

    const snap = tickTelemetry.snapshot(2000);
    expect(snap.map((s) => s.symbol)).toEqual(['EURUSD', 'XAUUSD']);
    expect(snap[0].repeatedPricePct).toBe(100);
    expect(snap[1].repeatedPricePct).toBeNull();
  });
});
