import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { marketDataService } from '../../src/modules/market-data/marketData.service';
import { getQuoteCurrencyToUsdRate, getQuoteCurrencyToUsdRateLastKnown } from '../../src/modules/trading/quoteConversion';

function fakeQuote(bid: number, ask: number) {
  return { symbol: '', bid, ask, timestamp: Date.now() };
}

describe('getQuoteCurrencyToUsdRate', () => {
  let getFreshQuoteSpy: ReturnType<typeof vi.spyOn>;
  let getQuoteSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    getFreshQuoteSpy = vi.spyOn(marketDataService, 'getFreshQuote');
    getQuoteSpy = vi.spyOn(marketDataService, 'getQuote');
  });

  afterEach(() => {
    getFreshQuoteSpy.mockRestore();
    getQuoteSpy.mockRestore();
  });

  it('returns 1 for a direct USD-quote pair with no lookup at all', () => {
    expect(getQuoteCurrencyToUsdRate('EURUSD')).toBe(1);
    expect(getFreshQuoteSpy).not.toHaveBeenCalled();
  });

  it('returns 1 for metals, which also settle in USD', () => {
    expect(getQuoteCurrencyToUsdRate('XAUUSD')).toBe(1);
    expect(getFreshQuoteSpy).not.toHaveBeenCalled();
  });

  it('inverts a fresh USD-base pair quote', () => {
    getFreshQuoteSpy.mockReturnValue(fakeQuote(150, 150.02));
    const rate = getQuoteCurrencyToUsdRate('USDJPY');
    expect(rate).toBeCloseTo(1 / 150.01, 10);
    expect(getFreshQuoteSpy).toHaveBeenCalledWith('USDJPY');
  });

  it('returns null (not a guessed rate) for a USD-base pair with no fresh quote', () => {
    getFreshQuoteSpy.mockReturnValue(undefined);
    expect(getQuoteCurrencyToUsdRate('USDJPY')).toBeNull();
  });

  it('resolves a cross pair via the inverted USDXXX pair when the direct XXXUSD pair is unavailable', () => {
    // EURJPY: quote currency is JPY. JPYUSD isn't a real symbol in this
    // platform's set, so it should fall through to the USDJPY inversion.
    getFreshQuoteSpy.mockImplementation((symbol: string) => {
      if (symbol === 'JPYUSD') return undefined;
      if (symbol === 'USDJPY') return fakeQuote(150, 150.02);
      return undefined;
    });
    const rate = getQuoteCurrencyToUsdRate('EURJPY');
    expect(rate).toBeCloseTo(1 / 150.01, 10);
  });

  it('resolves a cross pair via the direct XXXUSD pair without falling through to the inverted lookup', () => {
    // EURGBP: quote currency is GBP, and GBPUSD is a real direct pair.
    getFreshQuoteSpy.mockImplementation((symbol: string) => {
      if (symbol === 'GBPUSD') return fakeQuote(1.33, 1.34);
      return undefined;
    });
    const rate = getQuoteCurrencyToUsdRate('EURGBP');
    expect(rate).toBeCloseTo(1.335, 10);
    expect(getFreshQuoteSpy).toHaveBeenCalledWith('GBPUSD');
    expect(getFreshQuoteSpy).not.toHaveBeenCalledWith('USDGBP');
  });

  it('returns null when neither the direct nor inverted conversion pair has a fresh quote - not a guessed rate', () => {
    getFreshQuoteSpy.mockReturnValue(undefined);
    expect(getQuoteCurrencyToUsdRate('EURJPY')).toBeNull();
  });

  it('never falls back to the last-known (possibly stale) quote via getQuote', () => {
    // This is the direct regression guard for the bug: getFreshQuote
    // returning undefined (whether never-seen or stale) must not cause a
    // silent fallback to getQuote's unbounded last-known value.
    getFreshQuoteSpy.mockReturnValue(undefined);
    getQuoteSpy.mockReturnValue(fakeQuote(150, 150.02));

    expect(getQuoteCurrencyToUsdRate('USDJPY')).toBeNull();
    expect(getQuoteCurrencyToUsdRate('EURJPY')).toBeNull();
    expect(getQuoteSpy).not.toHaveBeenCalled();
  });
});

describe('getQuoteCurrencyToUsdRateLastKnown (margin-estimation variant)', () => {
  let getFreshQuoteSpy: ReturnType<typeof vi.spyOn>;
  let getQuoteSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    getFreshQuoteSpy = vi.spyOn(marketDataService, 'getFreshQuote');
    getQuoteSpy = vi.spyOn(marketDataService, 'getQuote');
  });

  afterEach(() => {
    getFreshQuoteSpy.mockRestore();
    getQuoteSpy.mockRestore();
  });

  it('returns 1 for USD-quote pairs with no lookup', () => {
    expect(getQuoteCurrencyToUsdRateLastKnown('EURUSD')).toBe(1);
    expect(getFreshQuoteSpy).not.toHaveBeenCalled();
    expect(getQuoteSpy).not.toHaveBeenCalled();
  });

  it('prefers a fresh quote when one exists', () => {
    getFreshQuoteSpy.mockReturnValue(fakeQuote(150, 150.02));
    getQuoteSpy.mockReturnValue(fakeQuote(999, 999));
    expect(getQuoteCurrencyToUsdRateLastKnown('USDJPY')).toBeCloseTo(1 / 150.01, 10);
  });

  it('falls back to the last-known quote when the fresh one is stale/absent - the deliberate difference from the settlement variant', () => {
    getFreshQuoteSpy.mockReturnValue(undefined);
    getQuoteSpy.mockReturnValue(fakeQuote(150, 150.02));
    expect(getQuoteCurrencyToUsdRateLastKnown('USDJPY')).toBeCloseTo(1 / 150.01, 10);
  });

  it('returns null only when no quote has ever been seen at all', () => {
    getFreshQuoteSpy.mockReturnValue(undefined);
    getQuoteSpy.mockReturnValue(undefined);
    expect(getQuoteCurrencyToUsdRateLastKnown('USDJPY')).toBeNull();
    expect(getQuoteCurrencyToUsdRateLastKnown('EURJPY')).toBeNull();
  });
});

describe('conversion-pair probes tolerate a provider that THROWS on unsupported symbols', () => {
  // Regression for a production incident (2026-08-13): the real hybrid
  // provider routes getQuote by symbol spec, and the spec lookup THROWS for
  // symbols outside the supported set - including the synthetic JPYUSD pair
  // these functions probe first for JPY crosses. Earlier tests mocked that
  // probe as returning undefined, hiding the throw; in production the
  // escape broke every GBPJPY/EURJPY close (SL/TP, manual close, and
  // breach liquidation) because the USDJPY-inversion fallback never ran.
  let getFreshQuoteSpy: ReturnType<typeof vi.spyOn>;
  let getQuoteSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    getFreshQuoteSpy = vi.spyOn(marketDataService, 'getFreshQuote');
    getQuoteSpy = vi.spyOn(marketDataService, 'getQuote');
  });

  afterEach(() => {
    getFreshQuoteSpy.mockRestore();
    getQuoteSpy.mockRestore();
  });

  it('settlement variant: falls through to the USDXXX inversion when the XXXUSD probe throws', () => {
    getFreshQuoteSpy.mockImplementation((symbol: string) => {
      if (symbol === 'JPYUSD') throw new Error('Unsupported symbol: JPYUSD');
      if (symbol === 'USDJPY') return fakeQuote(150, 150.02);
      return undefined;
    });

    expect(getQuoteCurrencyToUsdRate('GBPJPY')).toBeCloseTo(1 / 150.01, 10);
  });

  it('margin variant: falls through to the USDXXX inversion when the XXXUSD probe throws', () => {
    getFreshQuoteSpy.mockImplementation((symbol: string) => {
      if (symbol === 'JPYUSD') throw new Error('Unsupported symbol: JPYUSD');
      return undefined;
    });
    getQuoteSpy.mockImplementation((symbol: string) => {
      if (symbol === 'JPYUSD') throw new Error('Unsupported symbol: JPYUSD');
      if (symbol === 'USDJPY') return fakeQuote(150, 150.02);
      return undefined;
    });

    expect(getQuoteCurrencyToUsdRateLastKnown('GBPJPY')).toBeCloseTo(1 / 150.01, 10);
  });

  it('returns null (never throws) when every probe throws', () => {
    getFreshQuoteSpy.mockImplementation(() => {
      throw new Error('Unsupported symbol');
    });
    getQuoteSpy.mockImplementation(() => {
      throw new Error('Unsupported symbol');
    });

    expect(getQuoteCurrencyToUsdRate('GBPJPY')).toBeNull();
    expect(getQuoteCurrencyToUsdRateLastKnown('GBPJPY')).toBeNull();
  });
});
