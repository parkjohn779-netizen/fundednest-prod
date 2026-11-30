import { MarketDataProvider, Quote, HistoricalBar, HistoryTierMinutes } from './types';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

const HISTORY_COUNT = 5000; // OANDA's per-request candle maximum

/** No PRICE or HEARTBEAT for this long means the stream is dead even if the socket hasn't errored - abort and reconnect. OANDA heartbeats every ~5s, so 20s is four missed beats. */
const STREAM_SILENCE_TIMEOUT_MS = 20_000;
/** Reconnect backoff: quick first retry, capped so a hard outage doesn't hammer the API. */
const RECONNECT_BACKOFF_MS = [1_000, 5_000, 15_000];

const TIER_TO_GRANULARITY: Record<HistoryTierMinutes, string> = { 1: 'M1', 60: 'H1', 1440: 'D' };

function toOandaInstrument(symbol: string): string {
  // EURUSD -> EUR_USD, XAUUSD -> XAU_USD
  return `${symbol.slice(0, 3)}_${symbol.slice(3)}`;
}

interface OandaPricingResponse {
  prices: { instrument: string; bids: { price: string }[]; asks: { price: string }[]; time: string }[];
}

interface OandaStreamObject {
  type?: string;
  instrument?: string;
  bids?: { price: string }[];
  asks?: { price: string }[];
}

/**
 * Parses one newline-delimited JSON object from OANDA's pricing stream into
 * a Quote, or null for heartbeats/unparseable/non-finite payloads.
 * Exported for tests. Timestamp is ARRIVAL time, deliberately: OANDA's
 * `time` field is the last price CHANGE, so a quiet instrument would look
 * stale to getFreshQuote even though the stream is alive (same failure
 * mode as Twelve Data's minute-aligned timestamps, documented there).
 */
export function parseOandaStreamLine(line: string, now: number = Date.now()): Quote | null {
  let obj: OandaStreamObject;
  try {
    obj = JSON.parse(line) as OandaStreamObject;
  } catch {
    return null;
  }
  if (obj.type !== 'PRICE' || !obj.instrument) return null;

  const bid = Number(obj.bids?.[0]?.price);
  const ask = Number(obj.asks?.[0]?.price);
  // OANDA can stream an instrument with empty bids/asks (halted/thin
  // liquidity) - that must not become a NaN quote poisoning downstream
  // PnL/equity math.
  if (!Number.isFinite(bid) || !Number.isFinite(ask)) return null;

  return { symbol: obj.instrument.replace('_', ''), bid, ask, timestamp: now };
}

/**
 * OANDA v20 provider using the real-time pricing STREAM (not polling).
 * Upgraded from 1s REST polling after production telemetry showed the
 * previous fx/metals feed delivering ~1 tick every 2s with 42% repeated
 * prices - the streaming endpoint pushes every price change as it happens
 * (typically several per second on XAUUSD), which is the whole point of
 * the switch.
 *
 * Lifecycle: start() seeds all symbols with one REST pricing snapshot
 * (also fail-fast validation of credentials so the provider-chain
 * failover can react at boot), then holds a background stream loop with
 * its own reconnect/backoff and a silence watchdog. The outer
 * marketData.service health check remains the last line of defense - if
 * this provider goes fully quiet despite reconnects, the service fails
 * over exactly as it would for any dead provider.
 */
export class OandaMarketDataProvider implements MarketDataProvider {
  private quotes = new Map<string, Quote>();
  private handlers: Array<(quote: Quote) => void> = [];
  private stopped = false;
  private abortController: AbortController | null = null;
  private streamPromise: Promise<void> | null = null;
  private baseUrl = env.OANDA_ENV === 'live' ? 'https://api-fxtrade.oanda.com' : 'https://api-fxpractice.oanda.com';
  private streamUrl = env.OANDA_ENV === 'live' ? 'https://stream-fxtrade.oanda.com' : 'https://stream-fxpractice.oanda.com';

  async start(symbols: string[]): Promise<void> {
    if (!env.OANDA_API_KEY || !env.OANDA_ACCOUNT_ID) {
      throw new Error('OANDA_API_KEY and OANDA_ACCOUNT_ID must be set to use the oanda market data provider');
    }

    const instruments = symbols.map(toOandaInstrument).join(',');

    // Seed + credential check via one REST snapshot: a bad token/account id
    // fails start() immediately (so the fallback chain reacts at boot)
    // instead of surfacing minutes later as a silently-empty stream.
    const res = await fetch(
      `${this.baseUrl}/v3/accounts/${env.OANDA_ACCOUNT_ID}/pricing?instruments=${encodeURIComponent(instruments)}`,
      { headers: { Authorization: `Bearer ${env.OANDA_API_KEY}` } },
    );
    if (!res.ok) throw new Error(`OANDA pricing request failed: ${res.status}`);
    const data = (await res.json()) as OandaPricingResponse;
    const now = Date.now();
    for (const price of data.prices) {
      const bid = Number(price.bids[0]?.price);
      const ask = Number(price.asks[0]?.price);
      if (!Number.isFinite(bid) || !Number.isFinite(ask)) continue;
      const quote: Quote = { symbol: price.instrument.replace('_', ''), bid, ask, timestamp: now };
      this.quotes.set(quote.symbol, quote);
      this.handlers.forEach((h) => h(quote));
    }

    this.stopped = false;
    this.streamPromise = this.runStreamLoop(instruments);
  }

  private async runStreamLoop(instruments: string): Promise<void> {
    let failureStreak = 0;

    while (!this.stopped) {
      const controller = new AbortController();
      this.abortController = controller;

      // Silence watchdog: OANDA heartbeats every ~5s even in dead markets,
      // so a stream with no messages for STREAM_SILENCE_TIMEOUT_MS is
      // broken regardless of what the socket claims - abort triggers the
      // catch below and a reconnect.
      let watchdog: NodeJS.Timeout | null = null;
      const armWatchdog = () => {
        if (watchdog) clearTimeout(watchdog);
        watchdog = setTimeout(() => controller.abort(), STREAM_SILENCE_TIMEOUT_MS);
      };

      try {
        const res = await fetch(
          `${this.streamUrl}/v3/accounts/${env.OANDA_ACCOUNT_ID}/pricing/stream?instruments=${encodeURIComponent(instruments)}`,
          { headers: { Authorization: `Bearer ${env.OANDA_API_KEY}` }, signal: controller.signal },
        );
        if (!res.ok || !res.body) throw new Error(`OANDA stream request failed: ${res.status}`);

        logger.info('OANDA pricing stream connected');
        failureStreak = 0;
        armWatchdog();

        let buffer = '';
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          armWatchdog();
          buffer += Buffer.from(chunk).toString('utf8');

          let newlineIdx: number;
          while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, newlineIdx).trim();
            buffer = buffer.slice(newlineIdx + 1);
            if (!line) continue;
            const quote = parseOandaStreamLine(line);
            if (!quote) continue; // heartbeat / malformed / non-finite
            this.quotes.set(quote.symbol, quote);
            this.handlers.forEach((h) => h(quote));
          }
        }
        // Orderly end-of-stream from the server: treat like a disconnect.
        throw new Error('OANDA stream ended');
      } catch (err) {
        if (this.stopped) return;
        const backoff = RECONNECT_BACKOFF_MS[Math.min(failureStreak, RECONNECT_BACKOFF_MS.length - 1)];
        failureStreak++;
        logger.error({ err, failureStreak, backoff }, 'OANDA pricing stream dropped - reconnecting');
        await new Promise((resolve) => setTimeout(resolve, backoff));
      } finally {
        if (watchdog) clearTimeout(watchdog);
        this.abortController = null;
      }
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.abortController?.abort();
    // Wait for the loop to observe `stopped` so tests/restarts don't leak a
    // reconnecting loop into the next provider's lifetime.
    if (this.streamPromise) await this.streamPromise.catch(() => undefined);
    this.streamPromise = null;
  }

  getQuote(symbol: string): Quote | undefined {
    return this.quotes.get(symbol);
  }

  onQuote(handler: (quote: Quote) => void): void {
    this.handlers.push(handler);
  }

  async getHistoricalBars(symbol: string, resolutionMinutes: HistoryTierMinutes = 1): Promise<HistoricalBar[]> {
    const granularity = TIER_TO_GRANULARITY[resolutionMinutes] ?? 'M1';
    const res = await fetch(
      `${this.baseUrl}/v3/instruments/${toOandaInstrument(symbol)}/candles?granularity=${granularity}&count=${HISTORY_COUNT}&price=M`,
      { headers: { Authorization: `Bearer ${env.OANDA_API_KEY}` } },
    );
    if (!res.ok) {
      logger.warn({ symbol, granularity, status: res.status }, 'OANDA candles request failed');
      return [];
    }
    const data = (await res.json()) as {
      candles?: { time: string; complete: boolean; mid: { o: string; h: string; l: string; c: string } }[];
    };

    return (data.candles ?? [])
      .filter((c) => c.complete)
      .map((c) => ({
        time: Math.floor(new Date(c.time).getTime() / 1000),
        open: Number(c.mid.o),
        high: Number(c.mid.h),
        low: Number(c.mid.l),
        close: Number(c.mid.c),
      }))
      .sort((a, b) => a.time - b.time);
  }
}
