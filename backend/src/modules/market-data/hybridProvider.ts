import { MarketDataProvider, Quote, HistoricalBar, HistoryTierMinutes } from './types';
import { getSymbolSpec } from './symbols';
import { logger } from '../../config/logger';

/**
 * Routes crypto symbols to one provider and everything else (forex/metals) to
 * another, presenting both as a single MarketDataProvider so the rest of the
 * service (health monitoring, candle aggregation, failover) doesn't need to
 * know two connections are involved. Each leg keeps its own reconnect logic,
 * so a crypto-only or fx-only outage degrades just that half instead of the
 * whole feed - the outer service's own health check already only fails the
 * *entire* provider over once quotes across every tracked symbol go stale,
 * which requires both legs to be down at once.
 */
export class HybridMarketDataProvider implements MarketDataProvider {
  constructor(
    private readonly fxProvider: MarketDataProvider,
    private readonly cryptoProvider: MarketDataProvider,
  ) {}

  private legFor(symbol: string): MarketDataProvider {
    return getSymbolSpec(symbol).category === 'crypto' ? this.cryptoProvider : this.fxProvider;
  }

  /**
   * Which real feed serves each asset class. Surfaced so admin telemetry can
   * say "HYBRID = Twelve Data (FX & metals) + Binance (crypto)" instead of
   * just "HYBRID" - an operator asked to confirm the authoritative provider
   * is Twelve Data cannot do so from the word "hybrid" alone.
   */
  describeComposition(): { fx: string; crypto: string } {
    return {
      fx: this.fxProvider.constructor.name.replace(/MarketDataProvider$/, '').toLowerCase(),
      crypto: this.cryptoProvider.constructor.name.replace(/MarketDataProvider$/, '').toLowerCase(),
    };
  }

  async start(symbols: string[]): Promise<void> {
    const cryptoSymbols = symbols.filter((s) => getSymbolSpec(s).category === 'crypto');
    const fxSymbols = symbols.filter((s) => getSymbolSpec(s).category !== 'crypto');

    // The fx leg carries the bulk of tracked symbols - if it can't start,
    // the hybrid provider as a whole hasn't started, so the outer service's
    // fallback-provider logic kicks in exactly like a single-provider
    // failure would. A crypto-leg failure, by contrast, only loses crypto
    // pricing (already isolated by its own MAX_QUOTE_AGE_MS_CRYPTO
    // threshold) and shouldn't take forex/metals down with it.
    await this.fxProvider.start(fxSymbols);
    try {
      await this.cryptoProvider.start(cryptoSymbols);
    } catch (err) {
      logger.error({ err }, 'Crypto leg of hybrid market data provider failed to start - continuing with fx/metals only');
    }
  }

  async stop(): Promise<void> {
    await Promise.all([this.fxProvider.stop(), this.cryptoProvider.stop()]);
  }

  /** Delegates to whichever leg actually serves this symbol. */
  getBrokerSymbol(symbol: string): string | undefined {
    const leg = this.legFor(symbol);
    return leg.getBrokerSymbol?.(symbol);
  }

  getQuote(symbol: string): Quote | undefined {
    // A quote LOOKUP for a symbol outside the supported set answers
    // "undefined", it doesn't throw - getSymbolSpec inside legFor throws on
    // unknown symbols, and letting that escape here broke every JPY-cross
    // close in production: getQuoteCurrencyToUsdRate probes the synthetic
    // pair JPYUSD first (falling back to inverting USDJPY when it's not
    // quoted), and the probe itself exploded before the fallback could
    // run - taking down SL/TP execution, manual closes, and breach
    // liquidation for GBPJPY/EURJPY positions.
    try {
      return this.legFor(symbol).getQuote(symbol);
    } catch {
      return undefined;
    }
  }

  onQuote(handler: (quote: Quote) => void): void {
    this.fxProvider.onQuote(handler);
    this.cryptoProvider.onQuote(handler);
  }

  async getHistoricalBars(symbol: string, resolutionMinutes?: HistoryTierMinutes): Promise<HistoricalBar[]> {
    const leg = this.legFor(symbol);
    if (!leg.getHistoricalBars) return [];
    return leg.getHistoricalBars(symbol, resolutionMinutes);
  }
}
