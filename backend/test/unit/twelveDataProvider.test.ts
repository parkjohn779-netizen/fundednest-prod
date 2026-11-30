import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const { MockWebSocket, wsInstances } = vi.hoisted(() => {
  class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    readyState = MockWebSocket.OPEN;
    url: string;
    send = vi.fn();
    close = vi.fn();
    private listeners: Record<string, Array<(...args: unknown[]) => void>> = {};

    constructor(url: string) {
      this.url = url;
      wsInstances.push(this);
    }

    on(event: string, handler: (...args: unknown[]) => void) {
      (this.listeners[event] ??= []).push(handler);
      return this;
    }

    emit(event: string, ...args: unknown[]) {
      (this.listeners[event] ?? []).forEach((h) => h(...args));
    }
  }

  const wsInstances: InstanceType<typeof MockWebSocket>[] = [];
  return { MockWebSocket, wsInstances };
});

vi.mock('ws', () => ({ default: MockWebSocket }));

import {
  TwelveDataMarketDataProvider,
  parseSubscribeStatusFailures,
  parseTwelveDataDatetime,
  RESUBSCRIBE_RETRY_INTERVAL_MS,
  RECONNECT_BASE_DELAY_MS,
  MAX_HISTORY_RETRIES,
} from '../../src/modules/market-data/twelveDataProvider';

/** The heartbeat timer also calls ws.send every 10s, independent of subscribe/resubscribe traffic - filter it out so assertions about subscribe activity aren't polluted by heartbeat noise when fake time is advanced by minutes. */
function subscribeSends(ws: InstanceType<typeof MockWebSocket>): unknown[] {
  return (ws.send as ReturnType<typeof vi.fn>).mock.calls.map(([payload]) => JSON.parse(payload as string)).filter((p) => p.action === 'subscribe');
}

describe('parseSubscribeStatusFailures', () => {
  it('extracts symbols from an array of plain strings', () => {
    expect(parseSubscribeStatusFailures({ event: 'subscribe-status', fails: ['EUR/USD', 'GBP/USD'] })).toEqual(['EUR/USD', 'GBP/USD']);
  });

  it('extracts symbols from an array of {symbol} objects', () => {
    expect(parseSubscribeStatusFailures({ event: 'subscribe-status', fails: [{ symbol: 'EUR/USD' }, { symbol: 'XAU/USD' }] })).toEqual([
      'EUR/USD',
      'XAU/USD',
    ]);
  });

  it('handles mixed shapes', () => {
    expect(parseSubscribeStatusFailures({ event: 'subscribe-status', fails: ['GBP/USD', { symbol: 'XAU/USD' }] })).toEqual(['GBP/USD', 'XAU/USD']);
  });

  it('returns an empty array when fails is missing or not an array', () => {
    expect(parseSubscribeStatusFailures({ event: 'subscribe-status' })).toEqual([]);
    expect(parseSubscribeStatusFailures({ event: 'subscribe-status', fails: 'not-an-array' as unknown as unknown[] })).toEqual([]);
  });
});

describe('parseTwelveDataDatetime', () => {
  it('parses intraday (space-separated) datetimes as UTC', () => {
    expect(parseTwelveDataDatetime('2026-07-18 14:30:00')).toBe(Date.UTC(2026, 6, 18, 14, 30, 0) / 1000);
  });

  it('parses date-only daily datetimes as UTC midnight', () => {
    expect(parseTwelveDataDatetime('2026-07-18')).toBe(Date.UTC(2026, 6, 18, 0, 0, 0) / 1000);
  });
});

describe('TwelveDataMarketDataProvider.getHistoricalBars', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    wsInstances.length = 0;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.useRealTimers();
  });

  function jsonResponse(status: number, body: unknown): Response {
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    } as Response;
  }

  it('drops invalid bars from the response instead of returning them', async () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse(200, {
        status: 'ok',
        values: [
          { datetime: '2026-07-20 14:30:00', open: '100', high: '101', low: '99', close: '100.5' }, // valid (a Monday - not a closed-market weekend bar)
          { datetime: '2026-07-20 14:31:00', open: 'not-a-number', high: '101', low: '99', close: '100.5' }, // invalid: NaN open
        ],
      }),
    );

    const provider = new TwelveDataMarketDataProvider();
    const bars = await provider.getHistoricalBars('EURUSD', 1);

    expect(bars).toHaveLength(1);
    expect(bars[0].open).toBe(100);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('retries on 429 and succeeds once the rate limit clears', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, {}))
      .mockResolvedValueOnce(jsonResponse(429, {}))
      .mockResolvedValueOnce(
        jsonResponse(200, { status: 'ok', values: [{ datetime: '2026-07-20 14:30:00', open: '100', high: '101', low: '99', close: '100.5' }] }), // a Monday
      );
    global.fetch = fetchMock;

    const provider = new TwelveDataMarketDataProvider();
    const promise = provider.getHistoricalBars('EURUSD', 1);

    // Let the retry backoff timers resolve without needing real wall-clock delay.
    vi.useFakeTimers();
    await vi.runAllTimersAsync();
    const bars = await promise;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(bars).toHaveLength(1);
  });

  it('gives up after MAX_HISTORY_RETRIES consecutive 429s', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(429, {}));
    global.fetch = fetchMock;

    const provider = new TwelveDataMarketDataProvider();
    const promise = provider.getHistoricalBars('EURUSD', 1);

    vi.useFakeTimers();
    await vi.runAllTimersAsync();
    const bars = await promise;

    expect(fetchMock).toHaveBeenCalledTimes(MAX_HISTORY_RETRIES + 1);
    expect(bars).toEqual([]);
  });

  it('does not retry a non-429 failure (genuine no-data case)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { status: 'error', message: 'symbol not found' }));
    global.fetch = fetchMock;

    const provider = new TwelveDataMarketDataProvider();
    const bars = await provider.getHistoricalBars('EURUSD', 1);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bars).toEqual([]);
  });
});

describe('TwelveDataMarketDataProvider WebSocket resubscribe', () => {
  beforeEach(() => {
    wsInstances.length = 0;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries only the symbols that failed subscribe-status, not the full list, then stops retrying once cleared', async () => {
    const provider = new TwelveDataMarketDataProvider();
    await provider.start(['EURUSD', 'GBPUSD', 'XAUUSD']);

    const ws = wsInstances[0];
    ws.emit('open');
    expect(subscribeSends(ws)).toEqual([{ action: 'subscribe', params: { symbols: 'EUR/USD,GBP/USD,XAU/USD' } }]);

    ws.emit(
      'message',
      Buffer.from(JSON.stringify({ event: 'subscribe-status', status: 'error', fails: [{ symbol: 'GBP/USD' }, { symbol: 'XAU/USD' }] })),
    );

    await vi.advanceTimersByTimeAsync(RESUBSCRIBE_RETRY_INTERVAL_MS);
    expect(subscribeSends(ws)).toEqual([
      { action: 'subscribe', params: { symbols: 'EUR/USD,GBP/USD,XAU/USD' } },
      { action: 'subscribe', params: { symbols: 'GBP/USD,XAU/USD' } }, // only the failed subset, not the full list
    ]);

    // No new failure event since the retry - the next interval should not fire another retry.
    await vi.advanceTimersByTimeAsync(RESUBSCRIBE_RETRY_INTERVAL_MS);
    expect(subscribeSends(ws)).toHaveLength(2);

    await provider.stop();
  });

  it('clears any pending failed symbols on a fresh reconnect (does not carry a stale retry into the new connection)', async () => {
    const provider = new TwelveDataMarketDataProvider();
    await provider.start(['EURUSD']);

    const ws0 = wsInstances[0];
    ws0.emit('open');
    ws0.emit('message', Buffer.from(JSON.stringify({ event: 'subscribe-status', status: 'error', fails: [{ symbol: 'EUR/USD' }] })));

    // A real close triggers the actual reconnect path (new WebSocket via
    // connect(), scheduled after the backoff delay) - this is the faithful
    // way to exercise "does a fresh connection start clean," not just
    // re-emitting 'open' on the same instance (which would leave the first
    // heartbeat/resubscribe timers running orphaned alongside new ones,
    // since a real WebSocket only ever opens once per instance).
    ws0.emit('close');
    await vi.advanceTimersByTimeAsync(RECONNECT_BASE_DELAY_MS);

    const ws1 = wsInstances[1];
    expect(ws1).toBeDefined();
    ws1.emit('open');

    await vi.advanceTimersByTimeAsync(RESUBSCRIBE_RETRY_INTERVAL_MS);
    // Only the fresh connection's own initial subscribe - no resubscribe
    // fired, since failedSymbols was cleared on this new connection's open.
    expect(subscribeSends(ws1)).toEqual([{ action: 'subscribe', params: { symbols: 'EUR/USD' } }]);

    await provider.stop();
  });
});
