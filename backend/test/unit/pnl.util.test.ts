import { describe, expect, it } from 'vitest';
import { computeMarginRequired, computePipValue, computePnl } from '../../src/modules/trading/pnl.util';
import { getSymbolSpec } from '../../src/modules/market-data/symbols';

describe('computePnl', () => {
  it('computes profit for a winning buy on a USD-quote pair', () => {
    const pnl = computePnl('buy', 1.085, 1.09, 1, 100000);
    expect(pnl).toBeCloseTo(500, 5);
  });

  it('computes loss for a losing buy', () => {
    const pnl = computePnl('buy', 1.09, 1.085, 1, 100000);
    expect(pnl).toBeCloseTo(-500, 5);
  });

  it('inverts direction for a sell', () => {
    const buyPnl = computePnl('buy', 1.085, 1.09, 1, 100000);
    const sellPnl = computePnl('sell', 1.085, 1.09, 1, 100000);
    expect(sellPnl).toBeCloseTo(-buyPnl, 5);
  });

  it('applies the quote-currency-to-USD conversion for non-USD-quote pairs', () => {
    // USDJPY win of 50 pips at ~151.50, converted back to USD via 1/closePrice
    const pnl = computePnl('buy', 151.0, 151.5, 1, 100000, 1 / 151.5);
    expect(pnl).toBeCloseTo((0.5 * 100000) / 151.5, 5);
  });

  it('scales linearly with lot size', () => {
    const oneLot = computePnl('buy', 1.085, 1.09, 1, 100000);
    const twoLots = computePnl('buy', 1.085, 1.09, 2, 100000);
    expect(twoLots).toBeCloseTo(oneLot * 2, 5);
  });
});

describe('computeMarginRequired', () => {
  it('divides notional value by leverage', () => {
    const margin = computeMarginRequired(2340, 1, 100, 100);
    expect(margin).toBeCloseTo((2340 * 100) / 100, 5);
  });

  it('requires more margin for lower leverage', () => {
    const highLeverageMargin = computeMarginRequired(1.085, 1, 100000, 200);
    const lowLeverageMargin = computeMarginRequired(1.085, 1, 100000, 50);
    expect(lowLeverageMargin).toBeGreaterThan(highLeverageMargin);
  });

  it('converts a non-USD-quote notional to USD via the conversion rate', () => {
    // USDJPY at 150, 1 lot, 1:100: notional is 15,000,000 YEN = $100,000,
    // so margin must be $1,000 - not the $150,000 the unconverted
    // quote-currency notional implied (a ~150x overstatement that made JPY
    // pairs effectively untradeable).
    const margin = computeMarginRequired(150, 1, 100000, 100, 1 / 150);
    expect(margin).toBeCloseTo(1000, 5);
  });

  it('defaults the conversion rate to 1 for USD-quote pairs (backward compatible)', () => {
    expect(computeMarginRequired(1.085, 1, 100000, 100)).toBeCloseTo(computeMarginRequired(1.085, 1, 100000, 100, 1), 10);
  });
});

describe('computePipValue', () => {
  it('matches the manual pip-value calc for XAUUSD', () => {
    const spec = getSymbolSpec('XAUUSD');
    const pipValue = computePipValue(spec, 1);
    expect(pipValue).toBeCloseTo(spec.pipSize * spec.contractSize, 5);
  });
});
