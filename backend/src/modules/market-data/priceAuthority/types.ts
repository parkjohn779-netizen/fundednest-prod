/**
 * Canonical market-data types. Everything downstream of the provider layer
 * speaks these - never a broker-specific symbol, never a bare Quote whose
 * provenance and freshness are unknowable.
 */

/**
 * Freshness classification, derived from tick age against the symbol's
 * asset-class threshold.
 *
 * LAST_KNOWN is deliberately distinct from STALE. STALE means "this feed
 * should be delivering and isn't - something is wrong". LAST_KNOWN means
 * "this is the final legitimate price before the session closed, and
 * nothing is wrong". Collapsing them would either make a healthy weekend
 * look like an outage or make a real outage look like a weekend.
 */
export type TickStatus = 'LIVE' | 'DELAYED' | 'STALE' | 'LAST_KNOWN' | 'OFFLINE';

/**
 * Whether the instrument's session is actually trading. Deliberately a
 * SEPARATE dimension from freshness: a provider can emit a heartbeat or an
 * unchanged quote with a brand-new timestamp while the market is shut, so a
 * fresh tick is not evidence of an open market. Conflating the two is what
 * would let a weekend keep-alive be filled against.
 */
export type MarketStatus = 'OPEN' | 'CLOSED' | 'UNKNOWN';

/** Why a tick may not be executed against right now. */
export type ExecutionBlockReason =
  | 'MARKET_CLOSED'
  | 'NO_TICK'
  | 'STALE_QUOTE'
  | 'NOT_AUTHORITATIVE_PROVIDER'
  | 'STALE_EPOCH'
  | 'SYMBOL_EXECUTION_BLOCKED';

/**
 * Provider lifecycle. Promotion and demotion are deterministic functions of
 * measured health - never a manual toggle - so behavior is reproducible in
 * tests and in incident review.
 */
export type ProviderState =
  | 'HEALTHY'
  | 'DEGRADED'
  | 'STALE'
  | 'FAILOVER_PENDING'
  | 'SECONDARY_ACTIVE'
  | 'RECOVERING'
  | 'OFFLINE';

/** Outcome of comparing a broker's instrument metadata against our own SymbolSpec. */
export type SpecValidation = 'SPEC_MATCH' | 'SPEC_WARNING' | 'SPEC_CRITICAL_MISMATCH';

export interface CanonicalMarketTick {
  /** OUR canonical symbol - never the broker's decorated name. */
  symbol: string;
  bid: number;
  ask: number;
  mid: number;

  /** Which provider produced this tick. */
  provider: string;
  /**
   * The authority epoch in force when this tick was accepted. A tick whose
   * epoch is older than the authority's current epoch is a straggler from a
   * demoted provider and must never overwrite newer state.
   */
  providerEpoch: number;

  /** When the provider says the price was made, if it exposes that at all. */
  providerTimestamp?: number;
  /** When our process first saw the raw message. */
  receivedAt: number;
  /** When normalization completed and the tick became canonical. */
  normalizedAt: number;

  /** Monotonic per-symbol counter assigned by the authority, for out-of-order detection. */
  sequence: number;

  /** Age at classification time. */
  freshnessMs: number;
  /** Alias of freshnessMs under the name the admin panel and reports use. */
  quoteAgeMs: number;
  status: TickStatus;

  /**
   * Session state for this symbol at the moment the tick was READ, not
   * ingested. A tick accepted at 20:59 Friday was executable then and is
   * not at 21:01 - so this has to be recomputed on every read rather than
   * frozen onto the stored tick.
   */
  marketStatus: MarketStatus;

  /**
   * The single answer to "may an order fill against this right now". False
   * whenever the market is shut, regardless of how fresh the timestamp
   * looks. Callers must not reconstruct this from status/marketStatus
   * themselves - that is exactly the duplication that lets the two
   * dimensions drift apart.
   */
  executionEligible: boolean;
  /** Populated when executionEligible is false, for telemetry and error messages. */
  executionBlockReason?: ExecutionBlockReason;
}

export interface ProviderHealth {
  provider: string;
  state: ProviderState;
  /** Epoch at which this provider last became authoritative; 0 if it never has. */
  epoch: number;
  connected: boolean;
  lastTickAt: number | null;
  lastTickAgeMs: number | null;
  ticksReceived: number;
  ticksRejected: number;
  /** Symbols seen at least once vs symbols we asked for. */
  symbolsCovered: number;
  symbolsExpected: number;
  errorCount: number;
  /** Continuous healthy time, used for recovery hysteresis. */
  healthySinceMs: number | null;
  /** When the current connection was established - the basis for the coverage grace window. */
  connectedSinceMs: number | null;
  /** 0-100 composite; a summary for dashboards, never a substitute for the raw metrics above. */
  healthScore: number;
}

export interface TickRejection {
  reason:
    | 'NOT_AUTHORITATIVE_PROVIDER'
    | 'STALE_EPOCH'
    | 'UNKNOWN_SYMBOL'
    | 'MALFORMED'
    | 'CROSSED_BOOK'
    | 'ZERO_SPREAD'
    | 'OUT_OF_ORDER'
    | 'DUPLICATE'
    | 'SPEC_CRITICAL_MISMATCH';
  provider: string;
  symbol: string;
  detail?: string;
}

/**
 * Execution-staleness thresholds are NOT redefined here. They are imported
 * from the existing service so there is exactly one definition of "stale"
 * in the platform - a second, divergent copy is how a feed ends up
 * simultaneously "live" to the terminal and "stale" to the risk engine.
 *
 * The crypto threshold in particular is deliberately generous (90s, not a
 * few seconds): live production sampling showed ETHUSD/SOLUSD legitimately
 * unchanged for 38-40s at a stretch on a perfectly healthy feed. Tightening
 * it would block execution on live crypto. See quoteFreshness.ts.
 */
export { MAX_QUOTE_AGE_MS, MAX_QUOTE_AGE_MS_CRYPTO, isQuoteStale } from '../quoteFreshness';

/**
 * Age at which a tick stops being classified LIVE and becomes DELAYED.
 * Presentational only - it never gates execution, which is governed solely
 * by the imported staleness contract above. Kept well below those limits so
 * the admin panel surfaces a slowing feed before it becomes unusable.
 */
export const DELAYED_TICK_AGE_MS: Record<string, number> = {
  forex: 3_000,
  metal: 3_000,
  crypto: 10_000,
};
