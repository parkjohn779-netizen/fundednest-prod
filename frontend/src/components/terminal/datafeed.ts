import type {
  Bar,
  DatafeedConfiguration,
  HistoryCallback,
  LibrarySymbolInfo,
  PeriodParams,
  ResolutionString,
  ResolveCallback,
  SearchSymbolsCallback,
  SubscribeBarsCallback,
} from "@/types/charting_library/datafeed-api";
import type { IBasicDataFeed } from "@/types/charting_library/charting_library";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";

interface SymbolSpec {
  symbol: string;
  displayName: string;
  category: "forex" | "metal" | "crypto";
  pipSize: number;
  priceDecimals: number;
}

interface BackendCandle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
}

interface Quote {
  symbol: string;
  bid: number;
  ask: number;
  timestamp: number;
}

const SUPPORTED_RESOLUTIONS = ["1", "5", "15", "30", "60", "240", "1D"] as ResolutionString[];

function pricescaleFor(spec: SymbolSpec): number {
  return 10 ** spec.priceDecimals;
}

function symbolType(category: SymbolSpec["category"]): string {
  if (category === "metal") return "commodity";
  if (category === "crypto") return "crypto";
  return "forex";
}

// Tried declaring forex/metals as "24x5" (vs. crypto's "24x7") so
// TradingView would draw a weekend session gap instead of connecting bars
// across it - reverted. This vendored build's session parser throws "bad
// session: 24x5" ("24x5" isn't one of the presets *this* library version
// recognizes, even though "24x7" is), which corrupted symbol resolution
// entirely and blanked the whole chart. The actual phantom-candle fix lives
// on the backend (the market-hours gate on the tick/backfill/seed paths) -
// this session string was only ever a cosmetic gap-rendering layer on top
// of that, not load-bearing, so it's not worth re-attempting without first
// confirming the exact session-string grammar this specific bundled
// version accepts.
function sessionFor(): string {
  return "24x7";
}

function toLibrarySymbolInfo(spec: SymbolSpec): LibrarySymbolInfo {
  return {
    name: spec.symbol,
    ticker: spec.symbol,
    description: spec.displayName,
    type: symbolType(spec.category),
    session: sessionFor(),
    exchange: "FundedNest",
    listed_exchange: "FundedNest",
    timezone: "Etc/UTC",
    format: "price",
    pricescale: pricescaleFor(spec),
    minmov: 1,
    has_intraday: true,
    has_weekly_and_monthly: false,
    supported_resolutions: SUPPORTED_RESOLUTIONS,
    volume_precision: 0,
    data_status: "streaming",
  };
}

/**
 * Tracks, per active chart subscription, the boundary before which we've
 * *proven* no more history exists, so we know when to report `noData`
 * instead of re-requesting history we don't have.
 *
 * The backend always caps a response at `limit` bars (candleAggregator.ts's
 * `.slice(-limit)`) with no signal that more data exists beyond the cut -
 * so the oldest bar of a given response is NOT reliable proof of where
 * history actually ends; it might just be where the page size ran out. The
 * only real proof is a response shorter than what was asked for: if a
 * request for `to=T, limit=L` returns fewer than L bars, there is
 * genuinely nothing earlier than T, and that holds for any `to' <= T`, not
 * just for the oldest bar actually returned - so `T` itself, not
 * `bars[0].time`, is what gets recorded as the boundary.
 */
class HistoryCursor {
  private exhaustedTo = new Map<string, number>();

  hasMoreBefore(key: string, to: number): boolean {
    const boundary = this.exhaustedTo.get(key);
    return boundary === undefined || to > boundary;
  }

  record(key: string, requestedTo: number, requestedLimit: number, returnedCount: number, isFirstRequest: boolean): void {
    if (returnedCount === 0 && isFirstRequest) {
      // An empty *first* request means "nothing available yet" (a
      // just-activated provider that hasn't seeded this symbol into the
      // in-memory candle store) far more often than "this symbol genuinely
      // has zero history" - recording a boundary here would permanently
      // block scroll-back on this chart even after seeding finishes
      // moments later, since this datafeed instance lives for the whole
      // terminal session.
      return;
    }
    if (returnedCount >= requestedLimit) {
      // A full page proves nothing about what's older than it - could be
      // genuine exhaustion landing exactly on the limit, could be a lot
      // more sitting just beyond the cut. Only a short page is proof.
      return;
    }
    // Take the max, not the min: whichever of two overlapping/out-of-order
    // requests for this key resolves last, the boundary converges to the
    // strongest valid proof either one established, with no locking needed.
    const existing = this.exhaustedTo.get(key);
    if (existing === undefined || requestedTo > existing) this.exhaustedTo.set(key, requestedTo);
  }
}

export function createFundedNestDatafeed(getAccessToken: () => string): IBasicDataFeed {
  const historyCursor = new HistoryCursor();
  const subscriptions = new Map<string, { symbol: string; resolutionMinutes: number; handler: (quote: Quote) => void }>();
  // Most recently known bar per symbol:resolution, updated by both getBars
  // and live ticks - subscribeBars seeds from this instead of starting a
  // fresh single-tick bar, so the real (possibly multi-tick) open/high/low
  // already built for the currently-forming candle doesn't get silently
  // flattened into a doji the moment a chart subscribes (every initial
  // load, every symbol switch, every resolution switch).
  const lastKnownBar = new Map<string, Bar>();
  let symbolCache: SymbolSpec[] | null = null;

  async function loadSymbols(): Promise<SymbolSpec[]> {
    if (symbolCache) return symbolCache;
    symbolCache = await api.get<SymbolSpec[]>("/market-data/symbols");
    return symbolCache;
  }

  function resolutionToMinutes(resolution: ResolutionString): number {
    const raw = String(resolution);
    if (raw === "D" || raw === "1D") return 1440;
    if (raw.endsWith("D")) return Number(raw.slice(0, -1)) * 1440;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  return {
    onReady: (callback) => {
      setTimeout(() => {
        const configuration: DatafeedConfiguration = {
          supported_resolutions: SUPPORTED_RESOLUTIONS,
          exchanges: [{ value: "FundedNest", name: "FundedNest", desc: "FundedNest Liquidity" }],
          symbols_types: [
            { name: "Forex", value: "forex" },
            { name: "Commodity", value: "commodity" },
            { name: "Crypto", value: "crypto" },
          ],
          supports_marks: false,
          supports_timescale_marks: false,
        };
        callback(configuration);
      }, 0);
    },

    searchSymbols: (userInput, _exchange, _symbolType, onResult: SearchSymbolsCallback) => {
      loadSymbols().then((symbols) => {
        const matches = symbols.filter(
          (s) => s.symbol.toLowerCase().includes(userInput.toLowerCase()) || s.displayName.toLowerCase().includes(userInput.toLowerCase()),
        );
        onResult(
          matches.map((s) => ({
            symbol: s.symbol,
            full_name: s.symbol,
            description: s.displayName,
            exchange: "FundedNest",
            ticker: s.symbol,
            type: symbolType(s.category),
          })),
        );
      });
    },

    resolveSymbol: (symbolName, onResolve: ResolveCallback, onError) => {
      loadSymbols().then((symbols) => {
        const spec = symbols.find((s) => s.symbol === symbolName);
        if (!spec) {
          onError("Symbol not found");
          return;
        }
        onResolve(toLibrarySymbolInfo(spec));
      });
    },

    getBars: async (symbolInfo, resolution, periodParams: PeriodParams, onResult: HistoryCallback, onError) => {
      try {
        const resolutionMinutes = resolutionToMinutes(resolution);
        const key = `${symbolInfo.name}:${resolution}`;

        if (!periodParams.firstDataRequest && !historyCursor.hasMoreBefore(key, periodParams.to)) {
          onResult([], { noData: true });
          return;
        }

        const limit = Math.min(2000, Math.max(periodParams.countBack, 300));
        const candles = await api.get<BackendCandle[]>(
          `/market-data/candles/${symbolInfo.name}?resolution=${resolutionMinutes}&limit=${limit}&to=${periodParams.to}`,
        );

        // The backend is now the single source of truth for the `to`
        // boundary (candleAggregator.getBars filters `b.time < to`) - a
        // second client-side filter here would just be a second, separately
        // maintained copy of the same invariant, which is exactly the kind
        // of bug this fix is closing (the old inclusive/exclusive mismatch
        // between frontend and backend).
        historyCursor.record(key, periodParams.to, limit, candles.length, periodParams.firstDataRequest);

        const bars: Bar[] = candles.map((c) => ({
          time: c.time * 1000,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }));

        if (bars.length > 0) {
          const newest = bars[bars.length - 1];
          const existing = lastKnownBar.get(key);
          // Guard against an older paginated (scroll-back) request
          // overwriting a newer bar already known from a prior request or a
          // live tick.
          if (!existing || newest.time >= existing.time) lastKnownBar.set(key, newest);
        }

        // An empty *first* request means "nothing available yet" (a
        // just-activated provider that hasn't seeded/ticked this symbol
        // into the in-memory candle store) far more often than "this symbol
        // genuinely has zero history" - and the widget never retries
        // getBars once told noData:true, so reporting true here can leave
        // a permanently blank chart even after live ticks start arriving
        // moments later. Only a real, already-established boundary (the
        // historyCursor short-circuit above, reached once we've actually
        // seen data for this key) reports noData:true.
        const noData = bars.length === 0 && !periodParams.firstDataRequest;
        onResult(bars, { noData });
      } catch (err) {
        onError(err instanceof Error ? err.message : "Failed to load bars");
      }
    },

    subscribeBars: (symbolInfo, resolution, onTick: SubscribeBarsCallback, listenerGuid) => {
      const resolutionMinutes = resolutionToMinutes(resolution);
      const bucketSeconds = resolutionMinutes * 60;
      const key = `${symbolInfo.name}:${resolution}`;
      // Seed from the real bar getBars (or a prior live tick) most recently
      // produced for this exact symbol/resolution - not null. Starting from
      // null meant the very first tick after subscribing always replaced
      // the currently-forming candle with a flat doji at that one tick's
      // price, discarding whatever real open/high/low the bar already had.
      let currentBar: Bar | null = lastKnownBar.get(key) ?? null;

      const handler = (quote: Quote) => {
        if (quote.symbol !== symbolInfo.name) return;

        // BID, matching the backend's candle aggregation. These two build
        // the same series - the server the seeded history, this the forming
        // bar - so if they disagree on which side of the book to plot, the
        // live candle steps off the history by half a spread the moment a
        // chart loads.
        const chartPrice = quote.bid;
        const bucketTime = Math.floor(quote.timestamp / 1000 / bucketSeconds) * bucketSeconds * 1000;

        if (currentBar && currentBar.time === bucketTime) {
          currentBar = {
            ...currentBar,
            high: Math.max(currentBar.high, chartPrice),
            low: Math.min(currentBar.low, chartPrice),
            close: chartPrice,
          };
        } else {
          // A genuinely new bucket (the seeded bar, if any, belongs to an
          // earlier period) - nothing to preserve, start fresh.
          currentBar = { time: bucketTime, open: chartPrice, high: chartPrice, low: chartPrice, close: chartPrice };
        }

        lastKnownBar.set(key, currentBar);
        onTick(currentBar);
      };

      subscriptions.set(listenerGuid, { symbol: symbolInfo.name, resolutionMinutes, handler });
      getSocket(getAccessToken()).on("quote:tick", handler);
    },

    unsubscribeBars: (listenerGuid) => {
      const sub = subscriptions.get(listenerGuid);
      if (!sub) return;
      getSocket(getAccessToken()).off("quote:tick", sub.handler);
      subscriptions.delete(listenerGuid);
    },
  };
}
