import { describe, expect, it } from 'vitest';
import { isSaneQuote } from '../../src/modules/market-data/marketData.service';

describe('isSaneQuote', () => {
  it('accepts a normal quote', () => {
    expect(isSaneQuote({ symbol: 'EURUSD', bid: 1.1, ask: 1.1002, timestamp: Date.now() })).toBe(true);
  });

  it('rejects NaN bid or ask', () => {
    expect(isSaneQuote({ symbol: 'EURUSD', bid: NaN, ask: 1.1002, timestamp: Date.now() })).toBe(false);
    expect(isSaneQuote({ symbol: 'EURUSD', bid: 1.1, ask: NaN, timestamp: Date.now() })).toBe(false);
  });

  it('rejects zero or negative prices', () => {
    expect(isSaneQuote({ symbol: 'EURUSD', bid: 0, ask: 1.1002, timestamp: Date.now() })).toBe(false);
    expect(isSaneQuote({ symbol: 'EURUSD', bid: -1.1, ask: 1.1002, timestamp: Date.now() })).toBe(false);
  });

  it('rejects a crossed quote (bid > ask)', () => {
    expect(isSaneQuote({ symbol: 'EURUSD', bid: 1.1005, ask: 1.1, timestamp: Date.now() })).toBe(false);
  });

  it('accepts bid exactly equal to ask (zero spread, unusual but not malformed)', () => {
    expect(isSaneQuote({ symbol: 'EURUSD', bid: 1.1, ask: 1.1, timestamp: Date.now() })).toBe(true);
  });

  it('rejects Infinity', () => {
    expect(isSaneQuote({ symbol: 'EURUSD', bid: Infinity, ask: 1.1002, timestamp: Date.now() })).toBe(false);
  });
});
