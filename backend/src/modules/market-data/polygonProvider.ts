import { MarketDataProvider, Quote } from './types';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

const POLL_INTERVAL_MS = 2000;

function toPolygonTicker(symbol: string): string {
  // EURUSD -> C:EURUSD (Polygon forex ticker format)
  return `C:${symbol}`;
}

interface PolygonSnapshotResponse {
  ticker?: { lastQuote?: { p?: number; P?: number; b?: number; a?: number } };
}

export class PolygonMarketDataProvider implements MarketDataProvider {
  private quotes = new Map<string, Quote>();
  private handlers: Array<(quote: Quote) => void> = [];
  private timer: NodeJS.Timeout | null = null;
  private pollInFlight = false;

  async start(symbols: string[]): Promise<void> {
    if (!env.POLYGON_API_KEY) {
      throw new Error('POLYGON_API_KEY must be set to use the polygon market data provider');
    }

    const poll = async () => {
      if (this.pollInFlight) return;
      this.pollInFlight = true;
      try {
        await this.pollOnce(symbols);
      } finally {
        this.pollInFlight = false;
      }
    };

    await poll();
    this.timer = setInterval(poll, POLL_INTERVAL_MS);
  }

  private async pollOnce(symbols: string[]): Promise<void> {
    await Promise.all(
        symbols.map(async (symbol) => {
          try {
            const ticker = toPolygonTicker(symbol);
            const res = await fetch(
              `https://api.polygon.io/v2/snapshot/locale/global/markets/forex/tickers/${ticker}?apiKey=${env.POLYGON_API_KEY}`,
            );
            const data = (await res.json()) as PolygonSnapshotResponse;
            const lastQuote = data.ticker?.lastQuote;
            const bid = lastQuote?.b ?? lastQuote?.p;
            const ask = lastQuote?.a ?? lastQuote?.P;

            if (!bid || !ask) {
              logger.warn({ symbol, ticker }, 'Polygon returned no usable quote (symbol may be unsupported, e.g. metals)');
              return;
            }

            const quote: Quote = { symbol, bid, ask, timestamp: Date.now() };
            this.quotes.set(symbol, quote);
            this.handlers.forEach((h) => h(quote));
          } catch (err) {
            logger.error({ err, symbol }, 'Polygon price poll failed');
          }
        }),
    );
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  getQuote(symbol: string): Quote | undefined {
    return this.quotes.get(symbol);
  }

  onQuote(handler: (quote: Quote) => void): void {
    this.handlers.push(handler);
  }
}
