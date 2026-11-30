import WebSocket from 'ws';
import { MarketDataProvider, Quote, HistoricalBar, HistoryTierMinutes } from './types';
import { getSymbolSpec } from './symbols';
import { isValidCandle } from './candleAggregator';
import { isMarketOpenForCategory } from './marketHours';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

const WS_URL = 'wss://ws.twelvedata.com/v1/quotes/price';
const HEARTBEAT_INTERVAL_MS = 10_000;
export const RECONNECT_BASE_DELAY_MS = 5_000;
const RECONNECT_MAX_DELAY_MS = 5 * 60_000;
const HISTORY_OUTPUT_SIZE = 5000; // Twelve Data's per-request maximum
export const RESUBSCRIBE_RETRY_INTERVAL_MS = 5 * 60_000;
export const MAX_HISTORY_RETRIES = 2;
export const HISTORY_RETRY_BASE_DELAY_MS = 3_000;

const TIER_TO_INTERVAL: Record<HistoryTierMinutes, string> = { 1: '1min', 60: '1h', 1440: '1day' };

function toTwelveDataSymbol(symbol: string): string {
  // EURUSD -> EUR/USD, XAUUSD -> XAU/USD
  return `${symbol.slice(0, 3)}/${symbol.slice(3)}`;
}

function fromTwelveDataSymbol(tdSymbol: string): string {
  // EUR/USD -> EURUSD
  return tdSymbol.replace('/', '');
}

/**
 * Twelve Data's intraday `datetime` is space-separated ("yyyy-MM-dd
 * HH:mm:ss"), which is not valid ISO-8601 - `Date.parse` accepting it at all
 * relies on V8's lenient, non-spec-guaranteed fallback parser, not a
 * guarantee. Its daily `datetime` is date-only ("yyyy-MM-dd") with no time
 * component; blindly appending "Z" to that produces "yyyy-MM-ddZ", which
 * isn't valid ISO-8601 in any form. This only appends "Z" (and inserts the
 * required "T") when a time component is actually present; a bare date
 * string already parses as UTC midnight per spec with no suffix needed.
 */
export function parseTwelveDataDatetime(datetime: string): number {
  const iso = datetime.includes(' ') ? `${datetime.replace(' ', 'T')}Z` : datetime;
  return Math.floor(Date.parse(iso) / 1000);
}

/** Extracted from the subscribe-status handler so it can be unit tested without a live WebSocket. */
export function parseSubscribeStatusFailures(event: TwelveDataPriceEvent): string[] {
  if (!Array.isArray(event.fails)) return [];
  return event.fails.map((f) => (f && typeof f === 'object' && 'symbol' in f ? String((f as { symbol: unknown }).symbol) : String(f)));
}

interface TwelveDataPriceEvent {
  event: 'price' | 'subscribe-status' | 'heartbeat';
  symbol?: string;
  price?: number;
  bid?: number;
  ask?: number;
  timestamp?: number;
  status?: string;
  fails?: unknown[];
}

interface TwelveDataTimeSeriesResponse {
  status: string;
  message?: string;
  values?: { datetime: string; open: string; high: string; low: string; close: string }[];
}

/**
 * Real-time feed via Twelve Data's WebSocket price stream (not REST polling -
 * REST polling every symbol on an interval blows through free-tier rate
 * limits almost immediately). Historical bars for chart backfill come from
 * the separate `/time_series` REST endpoint, called once per symbol on
 * startup.
 */
export class TwelveDataMarketDataProvider implements MarketDataProvider {
  private quotes = new Map<string, Quote>();
  private handlers: Array<(quote: Quote) => void> = [];
  private ws: WebSocket | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private resubscribeTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private symbols: string[] = [];
  private consecutiveFailures = 0;
  private firstPriceLogged = false;
  /** TD-form symbols (e.g. "EUR/USD") that failed a subscribe-status check and haven't ticked since - retried periodically instead of staying silent for the life of the connection. */
  private failedSymbols = new Set<string>();

  async start(symbols: string[]): Promise<void> {
    if (!env.TWELVE_DATA_API_KEY) {
      throw new Error('TWELVE_DATA_API_KEY must be set to use the twelvedata market data provider');
    }

    this.symbols = symbols;
    this.stopped = false;
    this.connect();
  }

  private connect(): void {
    const ws = new WebSocket(`${WS_URL}?apikey=${env.TWELVE_DATA_API_KEY}`);
    this.ws = ws;

    ws.on('open', () => {
      this.consecutiveFailures = 0;
      this.firstPriceLogged = false;
      // A fresh connection starts clean - any symbol still broken will
      // surface again through its own subscribe-status event below.
      this.failedSymbols.clear();
      logger.info({ symbols: this.symbols.length }, 'Twelve Data WebSocket connected');

      const tdSymbols = this.symbols.map(toTwelveDataSymbol).join(',');
      ws.send(JSON.stringify({ action: 'subscribe', params: { symbols: tdSymbols } }));

      this.heartbeatTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ action: 'heartbeat' }));
      }, HEARTBEAT_INTERVAL_MS);

      // Retries only the still-failed subset, not the full symbol list -
      // keeps each retry proportional to the actual problem instead of a
      // full-reconnect-sized burst, and avoids duplicate subscriptions for
      // symbols that are already ticking fine.
      this.resubscribeTimer = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN || this.failedSymbols.size === 0) return;
        const retrying = [...this.failedSymbols];
        logger.info({ symbols: retrying }, 'Retrying subscribe for symbols that previously failed');
        ws.send(JSON.stringify({ action: 'subscribe', params: { symbols: retrying.join(',') } }));
        // Optimistic clear: assume the retry may have fixed a transient
        // issue. If a symbol is still broken, the next subscribe-status
        // event repopulates it and the next interval retries again -
        // bounded to once per RESUBSCRIBE_RETRY_INTERVAL_MS either way,
        // never an unbounded loop.
        this.failedSymbols.clear();
      }, RESUBSCRIBE_RETRY_INTERVAL_MS);
    });

    ws.on('message', (raw) => {
      try {
        const event = JSON.parse(raw.toString()) as TwelveDataPriceEvent;
        if (event.event === 'subscribe-status') {
          if (event.status !== 'ok') {
            const failedSymbols = parseSubscribeStatusFailures(event);
            failedSymbols.forEach((s) => this.failedSymbols.add(s));
            // error, not warn: previously this only logged a warning with no
            // retry, so a symbol reported here just looked frozen/delayed
            // with nothing to point at the actual cause and no recovery path
            // short of a full process restart. Now retried periodically (see
            // resubscribeTimer) instead of staying silent for the life of
            // the connection.
            logger.error({ status: event.status, failedSymbols, failedCount: failedSymbols.length }, 'Twelve Data rejected part of the subscribe request - will retry on a timer');
          }
          return;
        }
        if (event.event !== 'price' || !event.symbol || typeof event.price !== 'number') return;

        const symbol = fromTwelveDataSymbol(event.symbol);
        let spec;
        try {
          spec = getSymbolSpec(symbol);
        } catch {
          return; // symbol outside our supported set, ignore
        }

        if (!this.firstPriceLogged) {
          this.firstPriceLogged = true;
          logger.info({ symbol, price: event.price }, 'Twelve Data first price tick processed');
        }

        const hasRealSpread = typeof event.bid === 'number' && typeof event.ask === 'number';
        const spread = spec.pipSize * spec.spreadPips;

        // Always stamp with arrival time. Twelve Data's `timestamp` field is
        // minute-aligned for forex, so a tick received at second 59 of a
        // minute reports as 59s old - staleness checks (getFreshQuote,
        // checkHealth) then reject perfectly live quotes for most of every
        // minute, breaking order execution and triggering false failovers.
        const quote: Quote = {
          symbol,
          bid: hasRealSpread ? (event.bid as number) : Number((event.price - spread / 2).toFixed(5)),
          ask: hasRealSpread ? (event.ask as number) : Number((event.price + spread / 2).toFixed(5)),
          spreadSource: hasRealSpread ? 'provider' : 'synthetic',
          timestamp: Date.now(),
        };

        this.quotes.set(symbol, quote);
        this.handlers.forEach((h) => h(quote));
      } catch (err) {
        logger.error({ err }, 'Failed to parse Twelve Data WebSocket message');
      }
    });

    ws.on('error', (err) => {
      logger.error({ err }, 'Twelve Data WebSocket error');
    });

    ws.on('close', () => {
      if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
      if (this.resubscribeTimer) clearInterval(this.resubscribeTimer);
      this.resubscribeTimer = null;

      if (this.stopped) return;

      // Exponential backoff with a cap - a flat 5s retry forever (the
      // previous behavior) thundering-herds a genuinely down/rate-limited
      // provider and gives no signal that retries are failing repeatedly.
      this.consecutiveFailures += 1;
      const delayMs = Math.min(RECONNECT_BASE_DELAY_MS * 2 ** (this.consecutiveFailures - 1), RECONNECT_MAX_DELAY_MS);
      logger.warn({ delayMs, consecutiveFailures: this.consecutiveFailures }, 'Twelve Data WebSocket closed, reconnecting');
      this.reconnectTimer = setTimeout(() => this.connect(), delayMs);
    });
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.resubscribeTimer) clearInterval(this.resubscribeTimer);
    this.ws?.close();
    this.ws = null;
  }

  getQuote(symbol: string): Quote | undefined {
    return this.quotes.get(symbol);
  }

  onQuote(handler: (quote: Quote) => void): void {
    this.handlers.push(handler);
  }

  /**
   * Fetches one symbol/tier's worth of history, with a bounded retry
   * specifically for a 429 (rate-limited) response - previously any
   * non-'ok' response, including a rate limit, was treated identically to
   * "this symbol genuinely has no data" with no retry anywhere in the seed
   * sweep, so a symbol/tier that got rate-limited mid-sweep stayed empty
   * until the next full process restart.
   */
  async getHistoricalBars(symbol: string, resolutionMinutes: HistoryTierMinutes = 1): Promise<HistoricalBar[]> {
    const interval = TIER_TO_INTERVAL[resolutionMinutes] ?? '1min';
    const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(toTwelveDataSymbol(symbol))}&interval=${interval}&outputsize=${HISTORY_OUTPUT_SIZE}&timezone=UTC&apikey=${env.TWELVE_DATA_API_KEY}`;

    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url);

      if (res.status === 429) {
        if (attempt < MAX_HISTORY_RETRIES) {
          const delayMs = HISTORY_RETRY_BASE_DELAY_MS * 2 ** attempt;
          logger.warn({ symbol, interval, attempt, delayMs }, 'Twelve Data time_series rate-limited, retrying');
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
        logger.warn({ symbol, interval, attempts: attempt + 1 }, 'Twelve Data time_series still rate-limited after retries, giving up');
        return [];
      }

      if (!res.ok) {
        logger.warn({ symbol, interval, status: res.status }, 'Twelve Data time_series returned a non-ok HTTP status');
        return [];
      }

      const data = (await res.json()) as TwelveDataTimeSeriesResponse;

      if (data.status !== 'ok' || !data.values) {
        logger.warn({ symbol, interval, message: data.message }, 'Twelve Data time_series returned no historical data');
        return [];
      }

      const bars = data.values.map((v) => ({
        time: parseTwelveDataDatetime(v.datetime),
        open: Number(v.open),
        high: Number(v.high),
        low: Number(v.low),
        close: Number(v.close),
      }));

      // Defense in depth alongside the same gate on the live-tick path: if
      // Twelve Data's own history endpoint ever back-fills a closed-market
      // window with a repeated last-traded price (forex/metals close for
      // the weekend; crypto never does), that bar must not re-enter the
      // series here either - `isValidCandle` alone can't catch it since a
      // flat O=H=L=C bar is legitimate OHLC data on paper.
      const category = getSymbolSpec(symbol).category;
      const validBars = bars.filter((b) => isValidCandle(b) && isMarketOpenForCategory(category, new Date(b.time * 1000)));
      if (validBars.length < bars.length) {
        logger.warn({ symbol, interval, dropped: bars.length - validBars.length }, 'Dropped invalid or closed-market bars from Twelve Data time_series response');
      }

      return validBars.sort((a, b) => a.time - b.time);
    }
  }
}
