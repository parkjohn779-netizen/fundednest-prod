import WebSocket from 'ws';
import { MarketDataProvider, Quote, HistoricalBar, HistoryTierMinutes } from './types';
import { logger } from '../../config/logger';

const WS_BASE_URL = 'wss://stream.binance.com:9443/stream';
const RECONNECT_BASE_DELAY_MS = 5_000;
const RECONNECT_MAX_DELAY_MS = 5 * 60_000;
const HISTORY_OUTPUT_SIZE = 1000; // Binance's per-request kline maximum

const TIER_TO_INTERVAL: Record<HistoryTierMinutes, string> = { 1: '1m', 60: '1h', 1440: '1d' };

// BTCUSD -> BTCUSDT (Binance quotes crypto against USDT, not USD - the two
// are pegged 1:1 closely enough for display/execution purposes at this
// platform's scale, same convention every retail crypto CFD broker uses).
function toBinanceSymbol(symbol: string): string {
  return `${symbol}T`.toLowerCase();
}

function fromBinanceSymbol(binanceSymbol: string): string {
  return binanceSymbol.toUpperCase().replace(/T$/, '');
}

interface BinanceBookTickerEvent {
  stream: string;
  data: { s: string; b: string; a: string };
}

interface BinanceKline extends Array<unknown> {
  0: number; // open time (ms)
  1: string; // open
  2: string; // high
  3: string; // low
  4: string; // close
}

/**
 * Real-time feed via Binance's public combined WebSocket stream - no API key,
 * no signup, no rate limit on the public market-data streams. bookTicker
 * pushes a new top-of-book on every change, which for majors like BTC/ETH is
 * many times a second - genuinely faster than the ~1-3s cadence + up to ~40s
 * quiet stretches observed sampling crypto through Twelve Data's feed (see
 * MAX_QUOTE_AGE_MS_CRYPTO in marketData.service.ts).
 */
export class BinanceMarketDataProvider implements MarketDataProvider {
  private quotes = new Map<string, Quote>();
  private handlers: Array<(quote: Quote) => void> = [];
  private ws: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private symbols: string[] = [];
  private consecutiveFailures = 0;
  private firstPriceLogged = false;

  async start(symbols: string[]): Promise<void> {
    this.symbols = symbols;
    this.stopped = false;
    this.connect();
  }

  private connect(): void {
    const streams = this.symbols.map((s) => `${toBinanceSymbol(s)}@bookTicker`).join('/');
    const ws = new WebSocket(`${WS_BASE_URL}?streams=${streams}`);
    this.ws = ws;

    ws.on('open', () => {
      this.consecutiveFailures = 0;
      this.firstPriceLogged = false;
      logger.info({ symbols: this.symbols.length }, 'Binance WebSocket connected');
    });

    ws.on('message', (raw) => {
      try {
        const event = JSON.parse(raw.toString()) as BinanceBookTickerEvent;
        if (!event.data?.s || !event.data.b || !event.data.a) return;

        const symbol = fromBinanceSymbol(event.data.s);
        const bid = Number(event.data.b);
        const ask = Number(event.data.a);
        if (!Number.isFinite(bid) || !Number.isFinite(ask)) return;

        if (!this.firstPriceLogged) {
          this.firstPriceLogged = true;
          logger.info({ symbol, bid, ask }, 'Binance first price tick processed');
        }

        const quote: Quote = { symbol, bid, ask, timestamp: Date.now() };
        this.quotes.set(symbol, quote);
        this.handlers.forEach((h) => h(quote));
      } catch (err) {
        logger.error({ err }, 'Failed to parse Binance WebSocket message');
      }
    });

    ws.on('error', (err) => {
      logger.error({ err }, 'Binance WebSocket error');
    });

    ws.on('close', () => {
      if (this.stopped) return;

      this.consecutiveFailures += 1;
      const delayMs = Math.min(RECONNECT_BASE_DELAY_MS * 2 ** (this.consecutiveFailures - 1), RECONNECT_MAX_DELAY_MS);
      logger.warn({ delayMs, consecutiveFailures: this.consecutiveFailures }, 'Binance WebSocket closed, reconnecting');
      this.reconnectTimer = setTimeout(() => this.connect(), delayMs);
    });
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }

  getQuote(symbol: string): Quote | undefined {
    return this.quotes.get(symbol);
  }

  onQuote(handler: (quote: Quote) => void): void {
    this.handlers.push(handler);
  }

  async getHistoricalBars(symbol: string, resolutionMinutes: HistoryTierMinutes = 1): Promise<HistoricalBar[]> {
    const interval = TIER_TO_INTERVAL[resolutionMinutes] ?? '1m';
    const res = await fetch(
      `https://api.binance.com/api/v3/klines?symbol=${toBinanceSymbol(symbol).toUpperCase()}&interval=${interval}&limit=${HISTORY_OUTPUT_SIZE}`,
    );
    if (!res.ok) {
      logger.warn({ symbol, interval, status: res.status }, 'Binance klines request failed');
      return [];
    }
    const data = (await res.json()) as BinanceKline[];

    return data
      .map((k) => ({
        time: Math.floor(Number(k[0]) / 1000),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
      }))
      .sort((a, b) => a.time - b.time);
  }
}
