import { describe, expect, it } from 'vitest';
import { computeOpenCommission, computeCloseCommission } from '../../src/modules/trading/commission.util';
import { getSymbolSpec } from '../../src/modules/market-data/symbols';

describe('computeOpenCommission', () => {
  it('charges nothing on open for forex', () => {
    expect(computeOpenCommission(getSymbolSpec('EURUSD'), 1.1, 1)).toBe(0);
  });

  it('charges nothing on open for metals', () => {
    expect(computeOpenCommission(getSymbolSpec('XAUUSD'), 4000, 1)).toBe(0);
  });

  it('charges 0.05% of notional on open for crypto', () => {
    const spec = getSymbolSpec('BTCUSD');
    const commission = computeOpenCommission(spec, 110000, 1);
    expect(commission).toBeCloseTo(110000 * spec.contractSize * 1 * 0.0005, 5);
  });

  it('scales crypto open commission with lot size', () => {
    const spec = getSymbolSpec('BTCUSD');
    const oneLot = computeOpenCommission(spec, 110000, 1);
    const twoLots = computeOpenCommission(spec, 110000, 2);
    expect(twoLots).toBeCloseTo(oneLot * 2, 5);
  });
});

describe('computeCloseCommission', () => {
  it('charges $7 per lot round-turn for forex', () => {
    expect(computeCloseCommission(getSymbolSpec('EURUSD'), 1.1, 1)).toBe(7);
    expect(computeCloseCommission(getSymbolSpec('EURUSD'), 1.1, 2.5)).toBe(17.5);
  });

  it('charges $7 per lot for metals too', () => {
    expect(computeCloseCommission(getSymbolSpec('XAUUSD'), 4000, 1)).toBe(7);
  });

  it('charges 0.05% of notional on close for crypto', () => {
    const spec = getSymbolSpec('BTCUSD');
    const commission = computeCloseCommission(spec, 111000, 1);
    expect(commission).toBeCloseTo(111000 * spec.contractSize * 1 * 0.0005, 5);
  });

  it('is proportional to a partial-close lot size', () => {
    const full = computeCloseCommission(getSymbolSpec('EURUSD'), 1.1, 1);
    const partial = computeCloseCommission(getSymbolSpec('EURUSD'), 1.1, 0.3);
    expect(partial).toBeCloseTo(full * 0.3, 5);
  });
});
