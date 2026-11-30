// The package's default `import` condition resolves to a browser bundle
// (dists/esm-web) that crashes outside a browser ("window is not defined")
// - this explicit Node subpath is the one the SDK's own docs recommend for
// Node contexts and is what both tsx (runtime) and Vitest (tests) need.
import MetaApi, { SynchronizationListener, MetatraderSymbolPrice, StreamingMetaApiConnectionInstance, MetatraderAccount } from 'metaapi.cloud-sdk/node';
import { MarketDataProvider, Quote, HistoricalBar, HistoryTierMinutes } from './types';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

const TIER_TO_TIMEFRAME: Record<HistoryTierMinutes, string> = { 1: '1m', 60: '1h', 1440: '1d' };

/** Bounded wait for the one-time symbol-catalogue read; a closed market can delay full terminal sync well past this, and discovery must not block startup on it. */
const SYMBOL_DISCOVERY_TIMEOUT_SECONDS = 45;

/**
 * MT4/5 brokers routinely decorate instrument names with an account-class
 * suffix - OANDA Global Markets quotes `EURUSD.sml` / `XAUUSD.sml`, others
 * use `.m`, `.pro`, `.raw`, `_i`. The suffix denotes the contract class on
 * the BROKER's book; it does not change what the instrument is or what it's
 * worth, and our own contract sizes/pip values (symbols.ts) remain
 * authoritative for PnL either way.
 *
 * Resolution is discovered from the broker's live catalogue rather than
 * hardcoded, so pointing this provider at a different broker doesn't need a
 * code change. Exact match always wins; otherwise the shortest suffixed
 * candidate is chosen so the result is deterministic when a broker offers
 * several classes of the same instrument.
 */
export function resolveBrokerSymbol(ourSymbol: string, brokerSymbols: string[]): string | undefined {
  if (brokerSymbols.includes(ourSymbol)) return ourSymbol;

  const escaped = ourSymbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const suffixed = new RegExp(`^${escaped}[._-][A-Za-z0-9]{1,6}$`, 'i');
  const candidates = brokerSymbols.filter((b) => suffixed.test(b));
  if (candidates.length === 0) return undefined;

  return [...candidates].sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
}

/**
 * Real-time feed via a connected MT4/5 broker account (through MetaApi's
 * cloud bridge) rather than a market-data-only API. This mirrors whatever
 * tick rate the broker's own MT4/5 server pushes - typically sub-second for
 * majors during liquid hours, and not throttled by any free-tier rate limit
 * the way Twelve Data's forex feed is. Requires a real MT4/5 account (demo
 * is fine) connected under MetaApi's "MT Accounts" - this provider doesn't
 * (and can't) create that account itself.
 */
export class MetaApiMarketDataProvider implements MarketDataProvider {
  private quotes = new Map<string, Quote>();
  private handlers: Array<(quote: Quote) => void> = [];
  private api: MetaApi | null = null;
  private connection: StreamingMetaApiConnectionInstance | null = null;
  private listener: SynchronizationListener | null = null;
  private symbols: string[] = [];
  /** our canonical symbol -> the name this broker quotes it under. */
  private toBroker = new Map<string, string>();
  /** broker name -> our canonical symbol, so incoming ticks are translated back before any consumer sees them. */
  private toOurs = new Map<string, string>();

  /**
   * Reads the broker's instrument catalogue once so subscriptions and
   * incoming ticks can be name-mapped. Falls back to an identity mapping if
   * the catalogue can't be read - a broker that happens to use our exact
   * names still works, and a genuinely missing symbol simply never ticks
   * (the same outcome as before mapping existed).
   */
  private async discoverBrokerSymbols(account: MetatraderAccount): Promise<string[]> {
    const rpc = account.getRPCConnection();
    try {
      await rpc.connect();
      try {
        await rpc.waitSynchronized(SYMBOL_DISCOVERY_TIMEOUT_SECONDS);
      } catch {
        // Terminal sync can lag badly while the market is closed, but the
        // symbol catalogue is usually served regardless - try anyway.
        logger.warn('MetaApi terminal sync timed out during symbol discovery - attempting catalogue read anyway');
      }
      return await rpc.getSymbols();
    } catch (err) {
      logger.error({ err }, 'MetaApi symbol discovery failed - falling back to unmapped symbol names');
      return [];
    } finally {
      await rpc.close().catch(() => undefined);
    }
  }

  private buildSymbolMaps(ourSymbols: string[], brokerSymbols: string[]): void {
    this.toBroker.clear();
    this.toOurs.clear();
    const unmatched: string[] = [];

    for (const ours of ourSymbols) {
      const broker = brokerSymbols.length === 0 ? ours : resolveBrokerSymbol(ours, brokerSymbols);
      if (!broker) {
        unmatched.push(ours);
        continue;
      }
      this.toBroker.set(ours, broker);
      this.toOurs.set(broker, ours);
    }

    const renamed = [...this.toBroker.entries()].filter(([ours, broker]) => ours !== broker);
    if (renamed.length > 0) {
      logger.info(
        { count: renamed.length, sample: renamed.slice(0, 6).map(([o, b]) => `${o}->${b}`) },
        'MetaApi resolved broker-specific symbol names',
      );
    }
    if (unmatched.length > 0) {
      logger.warn({ unmatched }, 'MetaApi: broker does not offer these symbols under any recognised name - they will not tick');
    }
  }

  async start(symbols: string[]): Promise<void> {
    if (!env.META_API_TOKEN || !env.META_API_ACCOUNT_ID) {
      throw new Error('META_API_TOKEN and META_API_ACCOUNT_ID must be set to use the metaapi market data provider');
    }

    this.symbols = symbols;
    this.api = new MetaApi(env.META_API_TOKEN);

    const account = await this.api.metatraderAccountApi.getAccount(env.META_API_ACCOUNT_ID);

    // Resolve names BEFORE subscribing - subscribing to our canonical name
    // on a broker that quotes a suffixed variant silently yields a feed
    // that never ticks.
    this.buildSymbolMaps(symbols, await this.discoverBrokerSymbols(account));

    const connection = account.getStreamingConnection();
    this.connection = connection;

    const handlers = this.handlers;
    const quotes = this.quotes;
    const toOurs = this.toOurs;
    let firstPriceLogged = false;

    this.listener = new (class extends SynchronizationListener {
      async onSymbolPriceUpdated(): Promise<void> {
        // Superseded by onSymbolPricesUpdated below (batches all changed
        // symbols in one event) - implemented only because the base class
        // requires overriding the abstract method.
      }

      async onSymbolPricesUpdated(_instanceIndex: string, prices: MetatraderSymbolPrice[]): Promise<void> {
        for (const price of prices) {
          if (!Number.isFinite(price.bid) || !Number.isFinite(price.ask)) continue;

          // Translate back to OUR canonical name before anything downstream
          // sees it - the rule engine, execution engine and symbol specs all
          // key off our names, and a broker-suffixed symbol would miss every
          // lookup (and never match an open position).
          const ourSymbol = toOurs.get(price.symbol);
          if (!ourSymbol) continue;

          const quote: Quote = { symbol: ourSymbol, bid: price.bid, ask: price.ask, timestamp: Date.now() };

          if (!firstPriceLogged) {
            firstPriceLogged = true;
            logger.info({ symbol: ourSymbol, brokerSymbol: price.symbol, bid: price.bid, ask: price.ask }, 'MetaApi first price tick processed');
          }

          quotes.set(ourSymbol, quote);
          handlers.forEach((h) => h(quote));
        }
      }
    })();

    connection.addSynchronizationListener(this.listener);
    await connection.connect();
    await connection.waitSynchronized();

    for (const symbol of symbols) {
      const brokerSymbol = this.toBroker.get(symbol);
      if (!brokerSymbol) continue; // already logged as unmatched during discovery
      try {
        await connection.subscribeToMarketData(brokerSymbol, [{ type: 'quotes' }]);
      } catch (err) {
        // A symbol the connected broker doesn't offer (e.g. a crypto pair on
        // an account with no crypto CFDs) shouldn't take the whole feed down
        // - it just never ticks, same as any other genuinely untradeable
        // symbol on this account.
        logger.warn({ err, symbol, brokerSymbol }, 'MetaApi could not subscribe to symbol - broker may not offer it on this account');
      }
    }

    logger.info({ symbols: symbols.length }, 'MetaApi streaming connection established');
  }

  async stop(): Promise<void> {
    if (this.listener && this.connection) this.connection.removeSynchronizationListener(this.listener);
    await this.connection?.close();
    this.connection = null;
    this.listener = null;
    this.api = null;
    this.toBroker.clear();
    this.toOurs.clear();
  }

  /** Our canonical symbol -> this broker's decorated name (e.g. XAUUSD -> XAUUSD.sml). */
  getBrokerSymbol(symbol: string): string | undefined {
    return this.toBroker.get(symbol);
  }

  getQuote(symbol: string): Quote | undefined {
    return this.quotes.get(symbol);
  }

  onQuote(handler: (quote: Quote) => void): void {
    this.handlers.push(handler);
  }

  async getHistoricalBars(symbol: string, resolutionMinutes: HistoryTierMinutes = 1): Promise<HistoricalBar[]> {
    if (!this.api || !env.META_API_ACCOUNT_ID) return [];
    const timeframe = TIER_TO_TIMEFRAME[resolutionMinutes] ?? '1m';

    try {
      const account = await this.api.metatraderAccountApi.getAccount(env.META_API_ACCOUNT_ID);
      // MetaApi's historical candles load backwards from startTime and cap
      // at 1000 per call (vs. the 5000 other providers allow) - one call is
      // enough for a reasonable initial chart backfill.
      const candles = await account.getHistoricalCandles(this.toBroker.get(symbol) ?? symbol, timeframe, new Date(), 1000);

      return candles
        .map((c) => ({
          time: Math.floor(new Date(c.time).getTime() / 1000),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
        .sort((a, b) => a.time - b.time);
    } catch (err) {
      logger.warn({ err, symbol, timeframe }, 'MetaApi historical candles request failed');
      return [];
    }
  }
}
