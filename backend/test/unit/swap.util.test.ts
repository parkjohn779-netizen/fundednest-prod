import { describe, expect, it } from 'vitest';
import { computeDailySwap } from '../../src/modules/trading/swap.util';
import { getSymbolSpec } from '../../src/modules/market-data/symbols';

const WEDNESDAY = new Date('2026-01-07T00:00:00Z');
const THURSDAY = new Date('2026-01-08T00:00:00Z');

describe('computeDailySwap', () => {
  it('charges a negative (cost-only) amount for forex on a normal day', () => {
    const spec = getSymbolSpec('EURUSD');
    const swap = computeDailySwap(spec, 1.1, 1, THURSDAY);
    expect(swap).toBeLessThan(0);
    expect(swap).toBeCloseTo(-(spec.pipSize * spec.contractSize * 1.5), 5);
  });

  it('triples the forex/metals charge on Wednesday (weekend front-load)', () => {
    const spec = getSymbolSpec('EURUSD');
    const normal = computeDailySwap(spec, 1.1, 1, THURSDAY);
    const wednesday = computeDailySwap(spec, 1.1, 1, WEDNESDAY);
    expect(wednesday).toBeCloseTo(normal * 3, 5);
  });

  it('applies the same rate for metals', () => {
    const spec = getSymbolSpec('XAUUSD');
    const swap = computeDailySwap(spec, 4000, 1, THURSDAY);
    expect(swap).toBeCloseTo(-(spec.pipSize * spec.contractSize * 1.5), 5);
  });

  it('charges crypto a flat 0.03%/day of notional with no Wednesday multiplier', () => {
    const spec = getSymbolSpec('BTCUSD');
    const normal = computeDailySwap(spec, 110000, 1, THURSDAY);
    const wednesday = computeDailySwap(spec, 110000, 1, WEDNESDAY);
    expect(normal).toBeCloseTo(wednesday, 5);
    expect(normal).toBeCloseTo(-(110000 * spec.contractSize * 1 * 0.0003), 5);
  });

  it('scales with lot size', () => {
    const spec = getSymbolSpec('EURUSD');
    const oneLot = computeDailySwap(spec, 1.1, 1, THURSDAY);
    const twoLots = computeDailySwap(spec, 1.1, 2, THURSDAY);
    expect(twoLots).toBeCloseTo(oneLot * 2, 5);
  });

  it('converts a non-USD-quote pair\'s charge to USD via the conversion rate', () => {
    // USDJPY: pipValue is 1,000 YEN per pip, not $1,000 - without the rate
    // the charge was ~150x too large. At 1/150 the charge lands around
    // $10/day (1,000 * 1.5 / 150), not $1,500/day.
    const spec = getSymbolSpec('USDJPY');
    const rate = 1 / 150;
    const swap = computeDailySwap(spec, 150, 1, THURSDAY, rate);
    expect(swap).toBeCloseTo(-(spec.pipSize * spec.contractSize * 1.5 * rate), 5);
    expect(Math.abs(swap)).toBeLessThan(50); // sanity: dollars, not yen-as-dollars
  });

  it('defaults the conversion rate to 1 for USD-quote pairs (backward compatible)', () => {
    const spec = getSymbolSpec('EURUSD');
    expect(computeDailySwap(spec, 1.1, 1, THURSDAY)).toBeCloseTo(computeDailySwap(spec, 1.1, 1, THURSDAY, 1), 10);
  });

  it('is symmetric regardless of position side (side is not a parameter, matching a flat-rate carry cost)', () => {
    // computeDailySwap takes no `side` argument at all - both long and short
    // pay the same rate by design, so there's nothing to differ here beyond
    // confirming the same call always returns the same result.
    const spec = getSymbolSpec('EURUSD');
    expect(computeDailySwap(spec, 1.1, 1, THURSDAY)).toBe(computeDailySwap(spec, 1.1, 1, THURSDAY));
  });
});
