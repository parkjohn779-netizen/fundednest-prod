import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { emitToSocketBus } from '../../sockets/socketBus';
import { MarketDataProvider, Quote } from './types';
import { MockMarketDataProvider } from './mockProvider';
import { OandaMarketDataProvider } from './oandaProvider';
import { TwelveDataMarketDataProvider } from './twelveDataProvider';
import { PolygonMarketDataProvider } from './polygonProvider';
import { BinanceMarketDataProvider } from './binanceProvider';
import { HybridMarketDataProvider } from './hybridProvider';
import { MetaApiMarketDataProvider } from './metaApiProvider';
import { SUPPORTED_SYMBOLS, getSymbolSpec } from './symbols';
import { maxQuoteAgeMsFor } from './quoteFreshness';
import { isMarketOpenForCategory } from './marketHours';
import { QuoteSpikeFilter } from './spikeFilter';
import { candleAggregator, Candle, HISTORY_TIERS, maxBarsFor, isValidCandle } from './candleAggregator';
import { HistoryTierMinutes } from './types';
import { notifyAdmins } from '../notifications/adminAlert';
import { tickTelemetry } from './tickTelemetry';
import { ProviderManager } from './priceAuthority/providerManager';
import { PriceAuthority } from './priceAuthority/priceAuthority';
import { ShadowComparator, classifyShadowOutcome } from './priceAuthority/shadowComparator';
import { validateProviderTransition, TransitionQuote } from './priceAuthority/transitionValidator';
import { resolveMarketStatus } from './priceAuthority/tickValidator';

type ProviderName = 'oanda' | 'twelvedata' | 'polygon' | 'mock' | 'hybrid' | 'metaapi';

const HEALTH_CHECK_INTERVAL_MS = 30_000;
const RECOVERY_CHECK_INTERVAL_MS = 5 * 60_000;
/** No fresh tick across every tracked symbol for this long -> the active provider is treated as dead, not just briefly slow. */
const PROVIDER_DEAD_THRESHOLD_MS = 45_000;
/**
 * A brand-new connection gets more slack than an established one before its
 * silence counts as "dead" - during a rolling deploy the old and new
 * container briefly run in parallel (`start-first`), so the new one's
 * WebSocket can share a connect window with the outgoing container's still-
 * live one on the same API key, and has been observed taking up to ~60s to
 * start receiving ticks in that overlap (vs. under 2s with no overlap).
 * Longer than one health-check cycle on purpose so a single unlucky cycle
 * doesn't false-positive a live connection into a mock failover.
 */
const PROVIDER_WARMUP_GRACE_MS = 120_000;
/** A recovery-reactivated provider that dies before surviving this long counts as a "fast fail" toward the escalating cooldown below. */
const FAST_FAIL_SURVIVAL_MS = 2 * 60_000;
/** Recovery-attempt cooldown after consecutive fast fails: 5min, then 15min, then 30min, capped. Protects a struggling upstream (and our own API key/rate limits) from a reconnect storm every RECOVERY_CHECK_INTERVAL_MS regardless of how unhealthy it is. */
const RECOVERY_BACKOFF_STEPS_MS = [5 * 60_000, 15 * 60_000, 30 * 60_000];
/** How often the current forming candle (per symbol/tier) gets written to the database - frequent enough that a restart never loses more than this much of the in-progress bar. */

// Staleness thresholds live in the leaf module ./quoteFreshness so the
// PriceAuthority can share them without importing this service (which
// constructs the authority - a cycle). Re-exported so every existing
// importer of these names keeps working unchanged.
export { MAX_QUOTE_AGE_MS, MAX_QUOTE_AGE_MS_CRYPTO, isQuoteStale } from './quoteFreshness';

function buildProviderByName(name: ProviderName): MarketDataProvider {
  switch (name) {
    case 'oanda':
      return new OandaMarketDataProvider();
    case 'twelvedata':
      return new TwelveDataMarketDataProvider();
    case 'polygon':
      return new PolygonMarketDataProvider();
    case 'metaapi':
      return new MetaApiMarketDataProvider();
    case 'hybrid':
      // Crypto always rides Binance's free public feed in hybrid mode - it
      // needs no API key/signup and updates far faster than any of the
      // fx-oriented providers deliver crypto pairs. Forex/metals go through
      // whichever provider MARKET_DATA_FX_PROVIDER names.
      return new HybridMarketDataProvider(buildProviderByName(env.MARKET_DATA_FX_PROVIDER), new BinanceMarketDataProvider());
    default:
      return new MockMarketDataProvider();
  }
}

function hasCredentials(name: ProviderName): boolean {
  switch (name) {
    case 'oanda':
      return Boolean(env.OANDA_API_KEY && env.OANDA_ACCOUNT_ID);
    case 'twelvedata':
      return Boolean(env.TWELVE_DATA_API_KEY);
    case 'polygon':
      return Boolean(env.POLYGON_API_KEY);
    case 'metaapi':
      return Boolean(env.META_API_TOKEN && env.META_API_ACCOUNT_ID);
    case 'hybrid':
      // Binance's public feed needs no credentials - hybrid's requirement is
      // just whatever its configured fx leg needs.
      return hasCredentials(env.MARKET_DATA_FX_PROVIDER);
    default:
      return true;
  }
}

/**
 * Priority order this instance will fail over through: the configured
 * primary first, then any other real provider that has credentials
 * available (so a secondary can actually take over instead of jumping
 * straight to synthetic data), then mock as the absolute last resort so the
 * platform never goes fully dark.
 */
/**
 * Providers explicitly held back from the failover chain - connected and
 * measurable, never promotable. See MARKET_DATA_OBSERVATIONAL_PROVIDERS.
 */
export function observationalProviders(): Set<string> {
  return new Set(
    env.MARKET_DATA_OBSERVATIONAL_PROVIDERS.split(',')
      .map((n) => n.trim().toLowerCase())
      .filter(Boolean),
  );
}

function buildFallbackOrder(primary: ProviderName): ProviderName[] {
  const observational = observationalProviders();
  // The configured primary always wins over the observational list: naming a
  // provider as primary IS the act of promoting it, and silently refusing to
  // start the feed the operator explicitly asked for would be worse than the
  // accident this guard prevents.
  const others: ProviderName[] = (['oanda', 'twelvedata', 'polygon', 'metaapi'] as const).filter(
    (n) => n !== primary && hasCredentials(n) && !observational.has(n),
  );
  // With mock fallback disabled (production safety), a total real-feed
  // outage halts trading on stale-quote rejections rather than letting
  // live positions execute against synthetic prices.
  // Deduplicated: with MARKET_DATA_PROVIDER=mock the trailing last-resort
  // entry repeats the primary, which put a duplicate name in the failover
  // chain. ProviderManager keys providers by name and ranks them with
  // indexOf, so a repeat both double-counts the provider in health telemetry
  // and gives the later copy a rank it can never reach.
  const order = primary !== 'mock' && !env.MARKET_DATA_ALLOW_MOCK_FALLBACK ? [primary, ...others] : [primary, ...others, 'mock' as const];
  return [...new Set(order)];
}

/**
 * A malformed tick (NaN, non-positive, or crossed bid>ask) from a real
 * provider must never reach trading logic - candleAggregator.onQuote drops
 * non-finite values for its own bar state, but that alone didn't stop the
 * same bad tick from still being broadcast to every client and into
 * positionMonitor's SL/TP/trailing-stop checks. This is the single gate
 * every consumer sits behind.
 */
/**
 * The provider's own name for a symbol, where it publishes one. Optional
 * capability - most providers use our canonical names verbatim, so absence
 * means "same as ours" rather than "unknown".
 */
function resolveBrokerSymbolForTelemetry(provider: MarketDataProvider, symbol: string): string | null {
  return provider.getBrokerSymbol?.(symbol) ?? null;
}

const spikeFilter = new QuoteSpikeFilter();

export function isSaneQuote(quote: Quote): boolean {
  return Number.isFinite(quote.bid) && Number.isFinite(quote.ask) && quote.bid > 0 && quote.ask > 0 && quote.bid <= quote.ask;
}

/**
 * PriceAuthority migration surface.
 *
 * The authority is constructed unconditionally so it is always observable,
 * but what it GOVERNS depends on env.PRICE_AUTHORITY_MODE:
 *   off    - inert; the legacy provider path is untouched (instant rollback)
 *   shadow - runs alongside, records divergence, serves nobody (default)
 *   on     - serves every consumer
 *
 * The provider order below is the same chain the legacy failover already
 * uses, so the authority's epochs track real provider switches rather than
 * inventing a second, competing notion of "active provider".
 */
export const providerManager = new ProviderManager({ priority: buildFallbackOrder(env.MARKET_DATA_PROVIDER as ProviderName) });
export const priceAuthority = new PriceAuthority(providerManager);
export const shadowComparator = new ShadowComparator();

/** True when the authority - not the legacy path - is what consumers read. */
function authorityGoverns(): boolean {
  return env.PRICE_AUTHORITY_MODE === 'on';
}

function bindProvider(provider: MarketDataProvider): void {
  provider.onQuote((quote: Quote) => {
    if (!isSaneQuote(quote)) {
      logger.warn({ symbol: quote.symbol, bid: quote.bid, ask: quote.ask }, 'Dropping invalid quote tick before it reaches any consumer');
      return;
    }
    // Forex/metals close for the weekend; the provider can still deliver a
    // WS message during that window (a keep-alive or a re-delivery of the
    // last traded price), and nothing about that message's shape makes it
    // distinguishable from a real tick - it has a fresh timestamp and a
    // perfectly sane bid/ask. Left ungated, every such message minted a new
    // candle bucket at the stale price, producing a run of flat O=H=L=C
    // bars across the entire closed period. Dropping it here, before it
    // reaches the candle series or any client, is the single point that
    // stops that at the source.
    const marketOpen = isMarketOpenForCategory(getSymbolSpec(quote.symbol).category, new Date(quote.timestamp));
    if (!marketOpen) {
      // Closed-market messages still reach the AUTHORITY, for display only.
      //
      // Without this the authority holds nothing for a symbol whose session
      // is shut, so after a restart over a weekend the terminal would have
      // no price at all for FX and metals - while the legacy path happily
      // serves the provider's last cached quote. That asymmetry was the
      // blocker on enabling the authority.
      //
      // It is safe precisely because execution eligibility is evaluated at
      // READ time from the session calendar, not from tick freshness: these
      // ticks carry fresh timestamps but getExecutableTick refuses them with
      // MARKET_CLOSED regardless. Everything below this point is deliberately
      // skipped - a closed-market keep-alive must not mint a candle (the
      // flat O=H=L=C weekend bars this gate was added for), must not count
      // as feed cadence in telemetry, and must not be broadcast as a live
      // tick to connected terminals.
      if (env.PRICE_AUTHORITY_MODE !== 'off') {
        priceAuthority.ingest({
          symbol: quote.symbol,
          bid: quote.bid,
          ask: quote.ask,
          provider: marketDataService.getStatus().activeProvider,
          providerTimestamp: quote.timestamp,
          receivedAt: quote.timestamp,
        });
      }
      return;
    }
    if (!spikeFilter.accept(quote, getSymbolSpec(quote.symbol).category)) {
      logger.warn({ symbol: quote.symbol, bid: quote.bid, ask: quote.ask }, 'Holding back a suspected bad print until it is confirmed');
      return;
    }
    candleAggregator.onQuote(quote);
    // Recorded after the sanity/market-hours gates on purpose: telemetry
    // should describe the ticks consumers actually receive, and a symbol
    // whose only "ticks" are weekend keep-alives should read as silent
    // here exactly like it is for every consumer.
    tickTelemetry.record(quote);

    // Feed the authority from the SAME post-gate tick the legacy path uses,
    // so any divergence measured in shadow mode is attributable to the
    // authority itself rather than to a different input.
    if (env.PRICE_AUTHORITY_MODE !== 'off') {
      const activeName = marketDataService.getStatus().activeProvider;
      priceAuthority.ingest({
        symbol: quote.symbol,
        bid: quote.bid,
        ask: quote.ask,
        provider: activeName,
        providerTimestamp: quote.timestamp,
        receivedAt: quote.timestamp,
      });

      if (env.PRICE_AUTHORITY_MODE === 'shadow') {
        const now = Date.now();
        const result = shadowComparator.compare({
          symbol: quote.symbol,
          legacyDisplay: marketDataService.legacyQuote(quote.symbol),
          authorityDisplay: priceAuthority.getDisplayTick(quote.symbol, now),
          legacyExecutable: marketDataService.legacyFreshQuote(quote.symbol),
          authorityExecutable: priceAuthority.getExecutableTick(quote.symbol, now),
          marketStatus: resolveMarketStatus(quote.symbol, now),
          now,
        });
        // Logged at warn, once per occurrence, so an unexplained divergence
        // reaches the log pipeline rather than only a counter someone has to
        // remember to look at. Explained ones stay silent by design - a
        // weekend must not generate alert noise.
        if (result.outcome === 'UNEXPLAINED_DIVERGENCE') {
          logger.warn(
            { symbol: quote.symbol, reason: result.reason, legacy: result.legacy, authority: result.authority },
            'UNEXPLAINED_PRICE_AUTHORITY_DIVERGENCE',
          );
        }
      }
    }

    emitToSocketBus('quote:tick', quote);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Chart history is NOT persisted.
 *
 * Candles used to be upserted into MongoDB as they were fetched and as
 * they formed, then read back into memory on every boot. That made the
 * database a second, lagging copy of data the provider already serves
 * authoritatively, and it is the copy that goes wrong: a bar written
 * during a provider wobble, or one aggregated from a stale tick, persists
 * and is replayed into the chart on every restart thereafter. There is a
 * maintenance script in this repo whose entire job is deleting phantom
 * candles that got in this way, which is the clearest argument against
 * keeping the store.
 *
 * History now comes from the provider's own historical endpoint at
 * startup (see seedHistoricalBars below), and everything after that is
 * built in memory from live ticks. The provider is the source of truth for
 * the past, the socket is the source of truth for the present, and there
 * is no third copy to disagree with either.
 *
 * The trade is that a restart re-fetches rather than reading locally. At
 * the configured stagger that is seconds, and it buys a chart that cannot
 * show a bar the provider does not have.
 */

/**
 * Backfills historical bars from each provider's REST history endpoint.
 * Crypto (via Binance in hybrid mode) has no meaningful rate-limit concern
 * at this volume and seeds every symbol/tier concurrently; forex/metals are
 * staggered to respect whatever plan MARKET_DATA_HISTORICAL_STAGGER_MS is
 * tuned for (defaults to the free tier's 8-credits/minute cap; lower it on a
 * paid plan). Splitting the two means crypto charts don't sit empty for
 * minutes just because they're queued behind a rate-limited fx sweep.
 * Deliberately not awaited by the caller - this runs in the background so
 * server startup isn't blocked while the full sweep completes.
 */
async function seedHistoricalBars(provider: MarketDataProvider): Promise<void> {
  if (!provider.getHistoricalBars) return;
  const getHistoricalBars = provider.getHistoricalBars.bind(provider);

  const staggerMs = provider instanceof MockMarketDataProvider ? 0 : env.MARKET_DATA_HISTORICAL_STAGGER_MS;
  const cryptoSymbols = SUPPORTED_SYMBOLS.filter((s) => s.category === 'crypto');
  const rateLimitedSymbols = SUPPORTED_SYMBOLS.filter((s) => s.category !== 'crypto');

  async function seedOne(symbol: string, tierMinutes: HistoryTierMinutes): Promise<void> {
    try {
      const bars = await getHistoricalBars(symbol, tierMinutes);
      if (bars.length > 0) {
        candleAggregator.seedHistory(symbol, bars, tierMinutes);
      }
    } catch (err) {
      logger.warn({ err, symbol, tierMinutes }, 'Failed to seed historical bars for symbol');
    }
  }

  // 1-minute first so the default intraday chart fills fastest, then the
  // coarser tiers that give 1H/4H/1D charts months/years of depth.
  async function seedRateLimited(): Promise<void> {
    for (const tierMinutes of HISTORY_TIERS) {
      for (const s of rateLimitedSymbols) {
        await seedOne(s.symbol, tierMinutes);
        if (staggerMs > 0) await sleep(staggerMs);
      }
    }
  }

  async function seedCrypto(): Promise<void> {
    for (const tierMinutes of HISTORY_TIERS) {
      await Promise.all(cryptoSymbols.map((s) => seedOne(s.symbol, tierMinutes)));
    }
  }

  await Promise.all([seedRateLimited(), seedCrypto()]);
}

/**
 * Owns the live market-data provider and actively supervises its health -
 * on top of picking one provider at startup, this periodically checks
 * whether the active feed has actually gone dead (not just slow) and
 * hot-swaps to the next candidate in the fallback order, alerting admins in
 * real time rather than only being discoverable via a manual /status check.
 * It also periodically retries a higher-priority provider in the background
 * so the platform can recover off a degraded fallback automatically once
 * the primary comes back.
 */
class MarketDataService {
  private providerOrder: ProviderName[];
  private currentIndex = 0;
  private provider: MarketDataProvider;
  private started = false;
  private degraded = false;
  private healthTimer: NodeJS.Timeout | null = null;
  private recoveryTimer: NodeJS.Timeout | null = null;
  private switching = false;
  private activatedAt = 0;
  /** Consecutive times a recovery attempt reactivated the primary and it died again quickly - drives an escalating cooldown so a persistently unhealthy upstream doesn't get hammered with a fresh reconnect every 5 minutes forever. */
  private fastFailStreak = 0;
  private recoveryBackoffUntil = 0;
  /** Set once the no-fallback halt alert has fired for the current outage, cleared when a provider activates. */
  private haltAlerted = false;
  private fxOutageAlerted = false;

  constructor() {
    this.providerOrder = buildFallbackOrder(env.MARKET_DATA_PROVIDER as ProviderName);
    this.provider = buildProviderByName(this.providerOrder[0]);
  }

  async start(): Promise<void> {
    if (this.started) return;

    // Instant, network-free history from the last run before touching any
    // live provider - this is what makes a restart/redeploy show full chart
    // history immediately instead of an empty pane until REST reseeding (or
    // enough new live ticks) rebuilds it from scratch.

    for (let i = 0; i < this.providerOrder.length; i++) {
      const ok = await this.tryActivate(i, { seedHistory: true });
      if (ok) break;
      if (i === this.providerOrder.length - 1) {
        throw new Error('Every configured market data provider (including mock) failed to start');
      }
    }

    this.started = true;
    this.healthTimer = setInterval(() => void this.checkHealth(), HEALTH_CHECK_INTERVAL_MS);
    this.recoveryTimer = setInterval(() => void this.checkRecovery(), RECOVERY_CHECK_INTERVAL_MS);
  }

  async stop(): Promise<void> {
    if (this.healthTimer) clearInterval(this.healthTimer);
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);
    this.healthTimer = null;
    this.recoveryTimer = null;
    await this.provider.stop();
    this.started = false;
  }

  /**
   * Pre-migration behavior, always available regardless of mode. Used by
   * internal provider-health machinery (which must judge the PROVIDER, not
   * the authority) and by shadow comparison as the reference path.
   */
  legacyQuote(symbol: string): Quote | undefined {
    return spikeFilter.heldQuote(symbol) ?? this.provider.getQuote(symbol);
  }

  legacyFreshQuote(symbol: string): Quote | undefined {
    const quote = this.legacyQuote(symbol);
    if (!quote) return undefined;
    if (Date.now() - quote.timestamp > maxQuoteAgeMsFor(symbol)) return undefined;
    // Providers cache before the tick gate runs, so a weekend keep-alive
    // refreshes the timestamp on Friday's close. Without this a trader could
    // fill at that price and collect the Monday gap.
    if (!isMarketOpenForCategory(getSymbolSpec(symbol).category, new Date())) return undefined;
    return quote;
  }

  private legacyAllQuotes(): Quote[] {
    return SUPPORTED_SYMBOLS.map((s) => this.provider.getQuote(s.symbol)).filter((q): q is Quote => Boolean(q));
  }

  getQuote(symbol: string): Quote | undefined {
    if (!authorityGoverns()) return this.legacyQuote(symbol);
    const tick = priceAuthority.getTick(symbol);
    return tick ? { symbol: tick.symbol, bid: tick.bid, ask: tick.ask, timestamp: tick.providerTimestamp ?? tick.receivedAt } : undefined;
  }

  /** Same as getQuote, but returns undefined instead of a stale price - use this for anything that opens/closes a position or computes PnL/equity/margin. */
  getFreshQuote(symbol: string): Quote | undefined {
    if (!authorityGoverns()) return this.legacyFreshQuote(symbol);
    const tick = priceAuthority.getExecutableTick(symbol);
    return tick ? { symbol: tick.symbol, bid: tick.bid, ask: tick.ask, timestamp: tick.providerTimestamp ?? tick.receivedAt } : undefined;
  }

  getAllQuotes(): Quote[] {
    if (!authorityGoverns()) return this.legacyAllQuotes();
    return priceAuthority
      .getAllTicks()
      .map((t) => ({ symbol: t.symbol, bid: t.bid, ask: t.ask, timestamp: t.providerTimestamp ?? t.receivedAt }));
  }

  getCandles(symbol: string, resolutionMinutes?: number, limit?: number, to?: number): Candle[] {
    return candleAggregator.getBars(symbol, resolutionMinutes, limit, to);
  }

  getStatus() {
    return {
      activeProvider: this.providerOrder[this.currentIndex],
      configuredProvider: this.providerOrder[0],
      degraded: this.degraded,
      fallbackOrder: this.providerOrder,
    };
  }

  /**
   * Everything an operator needs to judge the PriceAuthority migration,
   * assembled from live state only.
   *
   * The single most important field is `authoritativeProvider`: it names the
   * provider whose prices consumers are ACTUALLY reading right now, derived
   * from the mode rather than from the authority's internal opinion. While
   * the mode is `shadow`, the legacy chain still governs, and this must say
   * so plainly - an operator seeing the authority's candidate here could
   * conclude a switch had happened when it had not.
   */
  getPriceAuthorityTelemetry(now = Date.now()) {
    const mode = env.PRICE_AUTHORITY_MODE;
    const legacyActive = this.providerOrder[this.currentIndex];
    const authorityActive = providerManager.active;

    const perSymbol = SUPPORTED_SYMBOLS.map((spec) => {
      const symbol = spec.symbol;
      const legacy = this.provider.getQuote(symbol);
      const authority = priceAuthority.getDisplayTick(symbol, now);
      const marketStatus = resolveMarketStatus(symbol, now);
      const telemetry = tickTelemetry.snapshot(now).find((t) => t.symbol === symbol);

      // Reuses the SAME classifier the live shadow comparison uses, rather
      // than a second inline copy - a panel that graded divergence by its
      // own rules could show "all clear" while the comparator was counting
      // unexplained differences, which is the worst possible failure for the
      // one screen an operator trusts.
      const comparison = classifyShadowOutcome({
        symbol,
        legacyDisplay: legacy,
        authorityDisplay: authority,
        legacyExecutable: this.legacyFreshQuote(symbol),
        authorityExecutable: priceAuthority.getExecutableTick(symbol, now),
        marketStatus,
        now,
      });

      return {
        symbol,
        marketStatus,
        marketOpen: marketStatus === 'OPEN',
        brokerSymbol: resolveBrokerSymbolForTelemetry(this.provider, symbol),
        // Defaults to 'synthetic' when absent: a provider that does not
        // declare provenance is not evidence of a real spread.
        spreadSource: legacy?.spreadSource ?? 'synthetic',
        observedSpread: legacy ? Number((legacy.ask - legacy.bid).toFixed(8)) : null,
        legacy: legacy ? { bid: legacy.bid, ask: legacy.ask, mid: (legacy.bid + legacy.ask) / 2, ageMs: now - legacy.timestamp } : null,
        authority: authority
          ? {
              bid: authority.bid,
              ask: authority.ask,
              mid: authority.mid,
              ageMs: authority.quoteAgeMs,
              quoteStatus: authority.status,
              provider: authority.provider,
              epoch: authority.providerEpoch,
              executionEligible: authority.executionEligible,
              executionBlockReason: authority.executionBlockReason ?? null,
            }
          : null,
        // Cadence figures come from the existing tick telemetry so the panel
        // shows one number per concept, not a second measurement of it.
        ticksPerMin: telemetry?.ticksPerMin ?? 0,
        gapP50Ms: telemetry?.gapP50Ms ?? null,
        gapP95Ms: telemetry?.gapP95Ms ?? null,
        repeatedPricePct: telemetry?.repeatedPricePct ?? null,
        executionBlocked: priceAuthority.isExecutionBlocked(symbol),
        outcome: comparison.outcome,
        divergenceReason: comparison.outcome === 'MATCH' ? null : comparison.reason,
        agrees: comparison.outcome === 'MATCH' || comparison.outcome === 'EXPLAINED_MARKET_CLOSED',
      };
    });

    const unexplained = perSymbol.filter((s) => s.outcome === 'UNEXPLAINED_DIVERGENCE');

    // "HYBRID" alone does not answer "is Twelve Data authoritative?". The
    // composition does, so it is reported rather than left for an operator
    // to infer from an env var they cannot see.
    const composition =
      this.provider instanceof HybridMarketDataProvider ? this.provider.describeComposition() : null;

    return {
      mode,
      composition,
      // Named for display; the frontend renders this verbatim so there is no
      // second place where "who is authoritative" could be computed wrongly.
      authoritativeProvider: (authorityGoverns() ? (authorityActive ?? legacyActive) : legacyActive).toUpperCase(),
      authorityGoverns: authorityGoverns(),
      legacyActiveProvider: legacyActive,
      authorityActiveProvider: authorityActive,
      authorityEpoch: providerManager.currentEpoch,
      degraded: this.degraded,
      fallbackOrder: this.providerOrder,
      providers: providerManager.snapshot(now).map((p) => ({
        ...p,
        // A chain entry can ALSO be a leg of the currently active hybrid
        // provider. Without this the panel shows "twelvedata / disconnected /
        // offline" while Twelve Data is in fact serving every FX quote -
        // alarming and exactly backwards.
        activeAsLegOf: composition && (p.provider === composition.fx || p.provider === composition.crypto) ? legacyActive : null,
        servesAssetClasses: composition
          ? [composition.fx === p.provider ? 'forex & metals' : null, composition.crypto === p.provider ? 'crypto' : null].filter(Boolean)
          : [],
      })),
      authorityStats: priceAuthority.getStats(),
      shadow: shadowComparator.getStats(),
      symbols: perSymbol,
      symbolsDisagreeing: perSymbol.filter((s) => !s.agrees).map((s) => s.symbol),
      symbolsUnexplained: unexplained.map((s) => s.symbol),
      closedMarketDisplayGap: perSymbol
        .filter((s) => s.outcome === 'LEGACY_ONLY_MARKET_CLOSED')
        .map((s) => s.symbol),
      marketOpenSymbols: perSymbol.filter((s) => s.marketOpen).length,
      executableSymbols: perSymbol.filter((s) => s.authority?.executionEligible).length,
      // Headline count, because a platform filling customer orders against a
      // manufactured spread should not have to be discovered symbol by symbol.
      syntheticSpreadSymbols: perSymbol.filter((s) => s.spreadSource === 'synthetic' && s.legacy).length,
    };
  }

  /** Attempts to start the candidate at `index`; only swaps it in (and retires the previous provider) once it's confirmed live. Returns false without disturbing the currently active provider if the candidate fails to start. */
  private async tryActivate(index: number, opts: { seedHistory: boolean }): Promise<boolean> {
    const name = this.providerOrder[index];
    const candidate = buildProviderByName(name);
    bindProvider(candidate);

    try {
      await candidate.start(SUPPORTED_SYMBOLS.map((s) => s.symbol));
    } catch (err) {
      logger.error({ err, provider: name }, 'Market data candidate provider failed to start');
      return false;
    }

    const previous = this.started ? this.provider : null;
    const wasDegraded = this.degraded;
    const previousName = this.providerOrder[this.currentIndex];

    // Provider-transition price sanity: before the whole book is re-marked
    // against a new feed, confirm the incoming prices are continuous with
    // the outgoing ones. A failover is precisely when a bad price does the
    // most damage - every open position reprices at once, so one garbage
    // quote can trigger mass SL/TP hits or a phantom drawdown breach across
    // every account simultaneously. Advisory on the legacy path (the
    // existing chain has always switched unconditionally, and refusing to
    // fail over could leave the platform with no feed at all), but recorded
    // and alerted so an operator sees it - and it FAILS CLOSED for the
    // authority, which withholds those symbols from execution.
    if (env.PRICE_AUTHORITY_MODE !== 'off' && previous && previous !== candidate) {
      const outgoing = new Map<string, TransitionQuote>();
      const incoming = new Map<string, TransitionQuote>();
      for (const spec of SUPPORTED_SYMBOLS) {
        const before = previous.getQuote(spec.symbol);
        const after = candidate.getQuote(spec.symbol);
        if (before) outgoing.set(spec.symbol, { symbol: spec.symbol, bid: before.bid, ask: before.ask, timestamp: before.timestamp });
        if (after) incoming.set(spec.symbol, { symbol: spec.symbol, bid: after.bid, ask: after.ask, timestamp: after.timestamp });
      }
      const transition = validateProviderTransition(outgoing, incoming);
      if (transition.verdict !== 'SAFE') {
        for (const symbol of transition.blockedSymbols) priceAuthority.blockExecution(symbol, true);
        logger.error(
          { from: previousName, to: name, blocked: transition.blockedSymbols, checks: transition.checks.filter((c) => c.verdict !== 'SAFE') },
          'FAILOVER_PRICE_VALIDATION_REQUIRED - incoming provider prices are not continuous; affected symbols withheld from execution',
        );
        void notifyAdmins({
          title: 'Market-data failover needs price validation',
          message: `Switching ${previousName} -> ${name}: ${transition.blockedSymbols.length} symbol(s) failed continuity checks and are withheld from execution until reviewed.`,
          severity: 'critical',
          link: '/admin/risk-engine',
        });
      } else {
        // A clean transition clears any prior block from an earlier switch.
        for (const spec of SUPPORTED_SYMBOLS) priceAuthority.blockExecution(spec.symbol, false);
      }
    }

    this.provider = candidate;
    this.currentIndex = index;
    this.degraded = name !== this.providerOrder[0];
    this.activatedAt = Date.now();
    this.haltAlerted = false;

    // Keep the authority's notion of the active provider in lockstep with
    // the legacy chain, so its epoch increments on real switches instead of
    // maintaining a second, competing view of who is authoritative.
    if (env.PRICE_AUTHORITY_MODE !== 'off') {
      if (previousName && previousName !== name) providerManager.setConnected(previousName, false);
      providerManager.setExpectedSymbols(name, SUPPORTED_SYMBOLS.length);
      providerManager.setConnected(name, true);
    }

    if (previous && previous !== candidate) void previous.stop();
    if (opts.seedHistory) void seedHistoricalBars(candidate);

    if (this.degraded && !wasDegraded) {
      logger.error({ provider: name, configuredProvider: this.providerOrder[0] }, 'Market data running on a fallback provider');
      const degradedSeverity = name === 'mock' ? 'critical' : 'high';
      const degradedMessage = `Market data feed switched to fallback provider "${name}" (configured primary: "${this.providerOrder[0]}").`;
      // notifyAdmins persists this to the shared admin Notification feed
      // (bell + /admin/notifications) and broadcasts the same 'admin:risk_alert'
      // socket event the risk-engine page listens for - no separate
      // emitToSocketBus call needed alongside it.
      void notifyAdmins({ title: 'Market data running on a fallback provider', message: degradedMessage, severity: degradedSeverity, link: '/admin/broker-liquidity' });
    } else if (!this.degraded && wasDegraded) {
      logger.info({ provider: name }, 'Market data recovered to primary provider');
      emitToSocketBus('admin:risk_alert', {
        type: 'market_data_recovered',
        severity: 'info',
        message: `Market data feed recovered to primary provider "${name}".`,
      });
    } else {
      logger.info({ provider: name }, 'Market data provider active');
    }

    return true;
  }

  /**
   * In hybrid mode live crypto ticks keep the provider looking healthy while
   * FX and metals are dead, which stops their SL/TP and breach checks with no
   * failover. Failover swaps the whole provider, so this one alerts instead.
   */
  private checkFxLegOutage(quotes: Quote[], now: number): void {
    const isFx = (q: Quote) => getSymbolSpec(q.symbol).category !== 'crypto';
    const fx = quotes.filter(isFx);
    const crypto = quotes.filter((q) => !isFx(q));
    const fxOpen = isMarketOpenForCategory('forex', new Date(now));
    const isDead = (q: Quote) => now - q.timestamp > PROVIDER_DEAD_THRESHOLD_MS;
    const outage = fxOpen && fx.length > 0 && crypto.length > 0 && fx.every(isDead) && !crypto.every(isDead);

    if (outage && !this.fxOutageAlerted) {
      logger.error('FX and metals feed is dead while crypto is live');
      void notifyAdmins({
        title: 'FX and metals feed is down',
        message: 'Crypto is still ticking, but FX and metals are stale. Their SL/TP and breach checks are not running until the feed recovers.',
        severity: 'critical',
        link: '/admin/broker-liquidity',
      });
    }
    this.fxOutageAlerted = outage;
  }

  /** Runs on every health-check tick: swaps forward to the next fallback candidate if the active feed looks dead across every tracked symbol. */
  private async checkHealth(): Promise<void> {
    if (this.switching) return;
    if (this.providerOrder[this.currentIndex] === 'mock') return; // already on the last resort - nothing further to fail over to

    const quotes = this.legacyAllQuotes();
    const now = Date.now();
    this.checkFxLegOutage(quotes, now);
    // A brand-new connection legitimately has zero quotes until its first
    // tick arrives - forex feeds push on price change, not a constant
    // heartbeat, so going quiet for the first health-check cycle after
    // activation is normal, not dead. Only treat "no quotes at all" as a
    // failure once the provider has had a full dead-threshold window to
    // produce a single tick; a provider that *had* quotes and they've all
    // gone stale is unambiguously dead regardless of how long it's been up.
    const stillWarmingUp = quotes.length === 0 && now - this.activatedAt < PROVIDER_WARMUP_GRACE_MS;
    const allStale = !stillWarmingUp && (quotes.length === 0 || quotes.every((q) => now - q.timestamp > PROVIDER_DEAD_THRESHOLD_MS));
    if (!allStale) {
      // A provider that healed via its own reconnect loop (without a
      // tryActivate) should re-arm the halt alert for the next outage.
      this.haltAlerted = false;
      return;
    }

    const nextIndex = this.currentIndex + 1;
    if (nextIndex >= this.providerOrder.length) {
      // Nothing left to fail over to (mock fallback disabled): trading is
      // effectively halted on stale-quote rejections until the provider's
      // own reconnect loop restores the feed. Alert admins, but only once
      // per outage - this branch re-runs on every health tick.
      if (!this.haltAlerted) {
        this.haltAlerted = true;
        logger.error({ provider: this.providerOrder[this.currentIndex] }, 'Market data feed is dead with no fallback available - trading is halted until the feed recovers');
        const haltedMessage = `Market data feed "${this.providerOrder[this.currentIndex]}" is down and no fallback is configured. Order execution is halted until the feed recovers.`;
        void notifyAdmins({ title: 'Market data feed is down - trading halted', message: haltedMessage, severity: 'critical', link: '/admin/broker-liquidity' });
      }
      return;
    }

    // A recovery-reactivated provider dying again almost immediately means
    // it's not just a blip - back off harder before trying it again so we
    // don't hammer a struggling upstream (or our own rate limit on it) every
    // RECOVERY_CHECK_INTERVAL_MS indefinitely.
    const survivedMs = now - this.activatedAt;
    if (this.currentIndex > 0 && survivedMs < FAST_FAIL_SURVIVAL_MS) {
      const step = Math.min(this.fastFailStreak, RECOVERY_BACKOFF_STEPS_MS.length - 1);
      this.recoveryBackoffUntil = now + RECOVERY_BACKOFF_STEPS_MS[step];
      this.fastFailStreak += 1;
      logger.warn(
        { survivedMs, fastFailStreak: this.fastFailStreak, backoffMs: RECOVERY_BACKOFF_STEPS_MS[step] },
        'Market data provider fast-failed after a recovery attempt, extending recovery cooldown',
      );
    } else {
      this.fastFailStreak = 0;
    }

    this.switching = true;
    try {
      logger.error({ provider: this.providerOrder[this.currentIndex] }, 'Market data provider appears dead (no fresh ticks on any symbol), failing over');
      // Reseed on failover too - a fallback provider (different symbol
      // coverage, different history depth) leaving charts empty until the
      // next restart isn't acceptable just because this wasn't the initial
      // startup.
      await this.tryActivate(nextIndex, { seedHistory: true });
    } finally {
      this.switching = false;
    }
  }

  /** Runs on a slower interval: if degraded, periodically retries a higher-priority provider so the platform can recover automatically once it's back. */
  private async checkRecovery(): Promise<void> {
    if (this.switching || !this.degraded) return;
    if (Date.now() < this.recoveryBackoffUntil) return;

    this.switching = true;
    try {
      // Walk from the top of the priority list down, stopping at (and not
      // going past) whatever we're currently running - the first candidate
      // that starts cleanly wins.
      for (let i = 0; i < this.currentIndex; i++) {
        const ok = await this.tryActivate(i, { seedHistory: true });
        if (ok) return;
      }
    } finally {
      this.switching = false;
    }
  }
}

export const marketDataService = new MarketDataService();
