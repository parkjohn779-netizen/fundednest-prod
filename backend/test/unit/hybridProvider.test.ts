import { describe, expect, it, vi } from 'vitest';
import { HybridMarketDataProvider } from '../../src/modules/market-data/hybridProvider';
import { MarketDataProvider, Quote } from '../../src/modules/market-data/types';

function fakeProvider(): MarketDataProvider & { started: string[] } {
  const quotes = new Map<string, Quote>();
  return {
    started: [],
    start: vi.fn(async function (this: { started: string[] }, symbols: string[]) {
      this.started = symbols;
    }),
    stop: vi.fn(async () => {}),
    getQuote: vi.fn((symbol: string) => quotes.get(symbol)),
    onQuote: vi.fn(),
    getHistoricalBars: vi.fn(async () => []),
  } as unknown as MarketDataProvider & { started: string[] };
}

describe('HybridMarketDataProvider', () => {
  it('routes crypto symbols to the crypto leg and everything else to the fx leg on start', async () => {
    const fx = fakeProvider();
    const crypto = fakeProvider();
    const hybrid = new HybridMarketDataProvider(fx, crypto);

    await hybrid.start(['EURUSD', 'XAUUSD', 'BTCUSD', 'ETHUSD']);

    expect(fx.start).toHaveBeenCalledWith(['EURUSD', 'XAUUSD']);
    expect(crypto.start).toHaveBeenCalledWith(['BTCUSD', 'ETHUSD']);
  });

  it('routes getQuote to the fx leg for forex/metal symbols', () => {
    const fx = fakeProvider();
    const crypto = fakeProvider();
    const hybrid = new HybridMarketDataProvider(fx, crypto);

    hybrid.getQuote('EURUSD');
    expect(fx.getQuote).toHaveBeenCalledWith('EURUSD');
    expect(crypto.getQuote).not.toHaveBeenCalled();
  });

  it('routes getQuote to the crypto leg for crypto symbols', () => {
    const fx = fakeProvider();
    const crypto = fakeProvider();
    const hybrid = new HybridMarketDataProvider(fx, crypto);

    hybrid.getQuote('BTCUSD');
    expect(crypto.getQuote).toHaveBeenCalledWith('BTCUSD');
    expect(fx.getQuote).not.toHaveBeenCalled();
  });

  it('registers the same onQuote handler on both legs', () => {
    const fx = fakeProvider();
    const crypto = fakeProvider();
    const hybrid = new HybridMarketDataProvider(fx, crypto);
    const handler = vi.fn();

    hybrid.onQuote(handler);

    expect(fx.onQuote).toHaveBeenCalledWith(handler);
    expect(crypto.onQuote).toHaveBeenCalledWith(handler);
  });

  it('does not let a crypto-leg start failure prevent the fx leg from starting', async () => {
    const fx = fakeProvider();
    const crypto = fakeProvider();
    crypto.start = vi.fn(async () => {
      throw new Error('Binance unreachable');
    });
    const hybrid = new HybridMarketDataProvider(fx, crypto);

    await expect(hybrid.start(['EURUSD', 'BTCUSD'])).resolves.not.toThrow();
    expect(fx.start).toHaveBeenCalledWith(['EURUSD']);
  });

  it('propagates an fx-leg start failure (the bulk of tracked symbols)', async () => {
    const fx = fakeProvider();
    fx.start = vi.fn(async () => {
      throw new Error('Twelve Data unreachable');
    });
    const crypto = fakeProvider();
    const hybrid = new HybridMarketDataProvider(fx, crypto);

    await expect(hybrid.start(['EURUSD', 'BTCUSD'])).rejects.toThrow('Twelve Data unreachable');
  });

  it('routes getHistoricalBars to the correct leg', async () => {
    const fx = fakeProvider();
    const crypto = fakeProvider();
    const hybrid = new HybridMarketDataProvider(fx, crypto);

    await hybrid.getHistoricalBars('BTCUSD', 1);
    expect(crypto.getHistoricalBars).toHaveBeenCalledWith('BTCUSD', 1);
    expect(fx.getHistoricalBars).not.toHaveBeenCalled();

    await hybrid.getHistoricalBars('EURUSD', 60);
    expect(fx.getHistoricalBars).toHaveBeenCalledWith('EURUSD', 60);
  });
});

describe('HybridMarketDataProvider.getQuote on unsupported symbols', () => {
  // Regression (2026-08-13 production incident): legFor -> getSymbolSpec
  // throws for symbols outside the supported set, and that throw escaping
  // getQuote broke JPY-cross conversion probes (JPYUSD) in the trading
  // path. A quote LOOKUP answers undefined for unknown symbols, it does
  // not throw.
  it('returns undefined instead of throwing for a symbol outside the supported set', () => {
    const fx = fakeProvider();
    const crypto = fakeProvider();
    const hybrid = new HybridMarketDataProvider(fx, crypto);

    expect(hybrid.getQuote('JPYUSD')).toBeUndefined();
    expect(fx.getQuote).not.toHaveBeenCalled();
    expect(crypto.getQuote).not.toHaveBeenCalled();
  });
});
