import { describe, expect, it } from 'vitest';
import { assertValidStopLossTakeProfit, assertValidLotSize } from '../../src/modules/trading/orderValidation.util';

describe('assertValidStopLossTakeProfit', () => {
  it('accepts a buy with SL below and TP above the reference price', () => {
    expect(() => assertValidStopLossTakeProfit('buy', 1.1, 1.09, 1.11)).not.toThrow();
  });

  it('rejects a buy with SL on the wrong side (above reference)', () => {
    expect(() => assertValidStopLossTakeProfit('buy', 1.1, 1.11)).toThrow(/Stop loss must be below/);
  });

  it('rejects a buy with TP on the wrong side (below reference)', () => {
    expect(() => assertValidStopLossTakeProfit('buy', 1.1, undefined, 1.09)).toThrow(/Take profit must be above/);
  });

  it('accepts a sell with SL above and TP below the reference price', () => {
    expect(() => assertValidStopLossTakeProfit('sell', 1.1, 1.11, 1.09)).not.toThrow();
  });

  it('rejects a sell with SL on the wrong side (below reference)', () => {
    expect(() => assertValidStopLossTakeProfit('sell', 1.1, 1.09)).toThrow(/Stop loss must be above/);
  });

  it('rejects a sell with TP on the wrong side (above reference)', () => {
    expect(() => assertValidStopLossTakeProfit('sell', 1.1, undefined, 1.11)).toThrow(/Take profit must be below/);
  });

  it('rejects a stop loss exactly at the reference price (would trigger immediately)', () => {
    expect(() => assertValidStopLossTakeProfit('buy', 1.1, 1.1)).toThrow();
  });

  it('allows omitting both stopLoss and takeProfit', () => {
    expect(() => assertValidStopLossTakeProfit('buy', 1.1)).not.toThrow();
  });
});

describe('assertValidLotSize', () => {
  it('accepts a lot size that is an exact multiple of the 0.01 step', () => {
    expect(() => assertValidLotSize(0.01)).not.toThrow();
    expect(() => assertValidLotSize(0.1)).not.toThrow();
    expect(() => assertValidLotSize(1)).not.toThrow();
    expect(() => assertValidLotSize(2.5)).not.toThrow();
    expect(() => assertValidLotSize(10.37)).not.toThrow();
  });

  it('rejects a lot size finer than the 0.01 step', () => {
    expect(() => assertValidLotSize(0.015)).toThrow(/increments of 0.01/);
    expect(() => assertValidLotSize(0.001)).toThrow(/increments of 0.01/);
  });

  it('rejects zero and negative lot sizes', () => {
    expect(() => assertValidLotSize(0)).toThrow(/greater than 0/);
    expect(() => assertValidLotSize(-0.5)).toThrow(/greater than 0/);
  });

  it('tolerates floating-point representation error at the step boundary', () => {
    // 0.1 + 0.2 style FP drift shouldn't false-positive as an invalid step
    expect(() => assertValidLotSize(0.29)).not.toThrow();
    expect(() => assertValidLotSize(1.11)).not.toThrow();
  });
});
