import { describe, expect, it } from 'vitest';
import { resolveBrokerSymbol } from '../../src/modules/market-data/metaApiProvider';

// The real catalogue read from OANDA_Global-Demo-1 on 2026-08-16: majors
// carry a .sml suffix while crosses and silver do not - the exact mix that
// makes a naive "exact match only" lookup silently produce a dead feed.
const OANDA_GLOBAL = [
  'EURUSD.sml', 'GBPUSD.sml', 'USDJPY.sml', 'AUDUSD.sml', 'EURGBP.sml', 'GBPJPY.sml', 'XAUUSD.sml',
  'XAGUSD', 'AUDCAD', 'AUDJPY', 'AUDNZD', 'CADJPY', 'CHFJPY', 'BTCUSD', 'ADAUSD',
  'AAPL_CFD.US', 'AU200', 'COPPER',
];

describe('resolveBrokerSymbol', () => {
  it('prefers an exact match over any suffixed variant', () => {
    expect(resolveBrokerSymbol('XAGUSD', OANDA_GLOBAL)).toBe('XAGUSD');
    expect(resolveBrokerSymbol('AUDCAD', OANDA_GLOBAL)).toBe('AUDCAD');
  });

  it('resolves the broker-suffixed name when there is no exact match', () => {
    expect(resolveBrokerSymbol('EURUSD', OANDA_GLOBAL)).toBe('EURUSD.sml');
    expect(resolveBrokerSymbol('XAUUSD', OANDA_GLOBAL)).toBe('XAUUSD.sml');
    expect(resolveBrokerSymbol('GBPJPY', OANDA_GLOBAL)).toBe('GBPJPY.sml');
  });

  it('covers every FX/metals symbol we trade against this real catalogue', () => {
    const ours = ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'EURGBP', 'GBPJPY', 'XAUUSD', 'XAGUSD', 'AUDCAD', 'AUDJPY', 'AUDNZD', 'CADJPY', 'CHFJPY'];
    for (const sym of ours) {
      expect(resolveBrokerSymbol(sym, OANDA_GLOBAL), `${sym} must resolve`).toBeDefined();
    }
  });

  it('returns undefined rather than a wrong guess when the broker has nothing matching', () => {
    expect(resolveBrokerSymbol('NZDCHF', OANDA_GLOBAL)).toBeUndefined();
    expect(resolveBrokerSymbol('SOLUSD', OANDA_GLOBAL)).toBeUndefined();
  });

  it('never matches a DIFFERENT instrument that merely shares a prefix', () => {
    // 'EURUSD' must not silently capture 'EURUSDT' (a crypto tether pair) -
    // that would quote a completely different market as if it were EURUSD.
    expect(resolveBrokerSymbol('EURUSD', ['EURUSDT'])).toBeUndefined();
    expect(resolveBrokerSymbol('AUD', ['AUDUSD'])).toBeUndefined();
    // A separator is required, so 'XAUUSD' can't grab 'XAUUSDX'.
    expect(resolveBrokerSymbol('XAUUSD', ['XAUUSDX'])).toBeUndefined();
  });

  it('supports the other common broker suffix conventions', () => {
    expect(resolveBrokerSymbol('EURUSD', ['EURUSD.m'])).toBe('EURUSD.m');
    expect(resolveBrokerSymbol('EURUSD', ['EURUSD.pro'])).toBe('EURUSD.pro');
    expect(resolveBrokerSymbol('EURUSD', ['EURUSD_i'])).toBe('EURUSD_i');
    expect(resolveBrokerSymbol('EURUSD', ['EURUSD-raw'])).toBe('EURUSD-raw');
  });

  it('is deterministic when a broker offers several contract classes', () => {
    const many = ['EURUSD.pro', 'EURUSD.m', 'EURUSD.sml'];
    // Shortest wins, then lexicographic - same answer on every restart, so a
    // process bounce can never silently switch which contract we quote.
    expect(resolveBrokerSymbol('EURUSD', many)).toBe('EURUSD.m');
    expect(resolveBrokerSymbol('EURUSD', [...many].reverse())).toBe('EURUSD.m');
  });

  it('is case-insensitive about the suffix but still anchored to the full stem', () => {
    expect(resolveBrokerSymbol('EURUSD', ['EURUSD.SML'])).toBe('EURUSD.SML');
    expect(resolveBrokerSymbol('EURUSD', ['GBPUSD.sml'])).toBeUndefined();
  });
});
