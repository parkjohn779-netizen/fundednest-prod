import { describe, expect, it } from 'vitest';
import { QuoteSpikeFilter } from '../../src/modules/market-data/spikeFilter';

const quote = (mid: number) => ({ symbol: 'XAUUSD', bid: mid - 0.1, ask: mid + 0.1, timestamp: Date.now() });

describe('QuoteSpikeFilter', () => {
  it('accepts normal movement', () => {
    const filter = new QuoteSpikeFilter();
    expect(filter.accept(quote(4000), 'metal')).toBe(true);
    expect(filter.accept(quote(4010), 'metal')).toBe(true);
  });

  it('rejects a one-off bad print and keeps serving the last good quote', () => {
    const filter = new QuoteSpikeFilter();
    filter.accept(quote(4000), 'metal');

    expect(filter.accept(quote(3900), 'metal')).toBe(false);
    expect(filter.heldQuote('XAUUSD')?.bid).toBeCloseTo(3999.9);

    expect(filter.accept(quote(4001), 'metal')).toBe(true);
    expect(filter.heldQuote('XAUUSD')).toBeUndefined();
  });

  it('lets a real gap through once it is confirmed', () => {
    const filter = new QuoteSpikeFilter();
    filter.accept(quote(4000), 'metal');

    expect(filter.accept(quote(3900), 'metal')).toBe(false);
    expect(filter.accept(quote(3901), 'metal')).toBe(false);
    expect(filter.accept(quote(3899), 'metal')).toBe(true);
  });

  it('does not count scattered bad prints as confirmation', () => {
    const filter = new QuoteSpikeFilter();
    filter.accept(quote(4000), 'metal');

    expect(filter.accept(quote(3900), 'metal')).toBe(false);
    expect(filter.accept(quote(3500), 'metal')).toBe(false);
    expect(filter.accept(quote(4500), 'metal')).toBe(false);
  });

  it('allows crypto a wider move than forex', () => {
    const filter = new QuoteSpikeFilter();
    filter.accept({ ...quote(100), symbol: 'BTCUSD' }, 'crypto');
    filter.accept({ ...quote(100), symbol: 'EURUSD' }, 'forex');

    expect(filter.accept({ ...quote(103), symbol: 'BTCUSD' }, 'crypto')).toBe(true);
    expect(filter.accept({ ...quote(103), symbol: 'EURUSD' }, 'forex')).toBe(false);
  });
});
