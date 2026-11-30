import { CanonicalMarketTick, TickRejection, TickStatus, MarketStatus, ExecutionBlockReason } from './types';
import { ProviderManager } from './providerManager';
import { validateTick, RawTick, classifyFreshness, maxAgeFor, resolveMarketStatus } from './tickValidator';

export interface AuthorityStats {
  accepted: number;
  rejected: number;
  rejectionsByReason: Record<string, number>;
}

/**
 * The single canonical price state for the entire platform.
 *
 * Every consumer - trading terminal, execution engine, risk engine, P&L -
 * reads from here and only from here. The point is not merely convenience:
 * if two subsystems could independently pick a provider, a failover could
 * leave the terminal showing one price while execution filled at another,
 * which is indistinguishable from manipulation from a trader's perspective
 * even when it is an honest bug.
 *
 * Ingest is intentionally strict. A tick becomes authoritative only if it
 * comes from the currently-authoritative provider, survives validation, and
 * carries a current epoch. Everything else is counted and dropped.
 */
export class PriceAuthority {
  private ticks = new Map<string, CanonicalMarketTick>();
  private sequences = new Map<string, number>();
  private stats: AuthorityStats = { accepted: 0, rejected: 0, rejectionsByReason: {} };
  private listeners: Array<(tick: CanonicalMarketTick) => void> = [];
  /** Symbols barred from execution by a critical broker-spec mismatch. */
  private executionBlocked = new Set<string>();

  constructor(private readonly manager: ProviderManager) {}

  /**
   * Offers a raw tick to the authority. Returns the canonical tick if it
   * became authoritative, or the rejection describing why it did not.
   */
  ingest(raw: RawTick, now = Date.now()): { tick?: CanonicalMarketTick; rejection?: TickRejection } {
    // Health is recorded for EVERY provider, including standbys - that is
    // how a demoted provider proves it has recovered without ever being
    // allowed to influence the price consumers read.
    this.manager.recordTick(raw.provider, raw.symbol, now);

    if (!this.manager.isAuthoritative(raw.provider)) {
      const rejection: TickRejection = {
        reason: 'NOT_AUTHORITATIVE_PROVIDER',
        provider: raw.provider,
        symbol: raw.symbol,
      };
      this.countRejection(rejection);
      return { rejection };
    }

    const previous = this.ticks.get(raw.symbol);
    const nextSequence = (this.sequences.get(raw.symbol) ?? 0) + 1;

    const result = validateTick(raw, {
      providerEpoch: this.manager.currentEpoch,
      previous,
      nextSequence,
      now,
    });

    if (!result.accepted) {
      this.manager.recordRejection(raw.provider);
      this.countRejection(result.rejection);
      return { rejection: result.rejection };
    }

    this.sequences.set(raw.symbol, nextSequence);
    this.ticks.set(raw.symbol, result.tick);
    this.stats.accepted++;

    for (const listener of this.listeners) listener(result.tick);
    return { tick: result.tick };
  }

  private countRejection(rejection: TickRejection): void {
    this.stats.rejected++;
    this.stats.rejectionsByReason[rejection.reason] = (this.stats.rejectionsByReason[rejection.reason] ?? 0) + 1;
  }

  onTick(listener: (tick: CanonicalMarketTick) => void): void {
    this.listeners.push(listener);
  }

  /**
   * Recomputes every clock- and session-dependent field for a stored tick.
   *
   * Freshness AND market status are both evaluated here, at read time,
   * because both change while a tick simply sits in the map: a tick that
   * was LIVE becomes STALE by ageing, and a tick that was executable at
   * 20:59 Friday is not at 21:01. Anything that froze these at ingest would
   * hand out a stale answer with full confidence.
   */
  private decorate(tick: CanonicalMarketTick, now: number): CanonicalMarketTick {
    const symbol = tick.symbol;
    const freshnessMs = now - (tick.providerTimestamp ?? tick.receivedAt);
    const marketStatus = resolveMarketStatus(symbol, now);
    const fresh = freshnessMs <= maxAgeFor(symbol);

    // LAST_KNOWN vs STALE is a statement about WHY the price stopped moving.
    // A closed session is not a fault; an open session with no ticks is.
    const status: TickStatus =
      marketStatus === 'CLOSED' && !fresh ? 'LAST_KNOWN' : classifyFreshness(symbol, freshnessMs);

    const blockReason = this.executionBlockReasonFor(tick, marketStatus, fresh);

    return {
      ...tick,
      freshnessMs,
      quoteAgeMs: freshnessMs,
      status,
      marketStatus,
      executionEligible: blockReason === undefined,
      executionBlockReason: blockReason,
    };
  }

  /**
   * The full execution gate, in one place so no caller can implement a
   * partial version of it. Order is chosen so the reason returned is the
   * most useful one to show an operator or a trader.
   */
  private executionBlockReasonFor(
    tick: CanonicalMarketTick,
    marketStatus: MarketStatus,
    fresh: boolean,
  ): ExecutionBlockReason | undefined {
    if (this.executionBlocked.has(tick.symbol)) return 'SYMBOL_EXECUTION_BLOCKED';
    // Checked BEFORE freshness on purpose. A weekend keep-alive carries a
    // brand-new provider timestamp, so it is perfectly "fresh" - freshness
    // must never be able to satisfy the market-open requirement.
    if (marketStatus !== 'OPEN') return 'MARKET_CLOSED';
    if (!this.manager.isAuthoritative(tick.provider)) return 'NOT_AUTHORITATIVE_PROVIDER';
    if (tick.providerEpoch !== this.manager.currentEpoch) return 'STALE_EPOCH';
    if (!fresh) return 'STALE_QUOTE';
    return undefined;
  }

  /**
   * The DISPLAY contract: the last legitimate quote we hold, whatever the
   * session state. Returns a tick annotated with marketStatus and
   * executionEligible so a caller cannot mistake a closed-market price for
   * a live tradeable one - the terminal shows "Market Closed" alongside the
   * final price rather than an empty pane or a fake live quote.
   */
  getDisplayTick(symbol: string, now = Date.now()): CanonicalMarketTick | undefined {
    const tick = this.ticks.get(symbol);
    if (!tick) return undefined;
    return this.decorate(tick, now);
  }

  /** Alias retained for existing callers; display semantics. */
  getTick(symbol: string, now = Date.now()): CanonicalMarketTick | undefined {
    return this.getDisplayTick(symbol, now);
  }

  /**
   * The EXECUTION contract: returns a tick ONLY if an order may legitimately
   * fill against it right now. Undefined means callers must refuse the order
   * rather than substitute a guess.
   *
   * Requires ALL of: market open, provider authoritative, current epoch,
   * within the freshness threshold, passed validation at ingest, and the
   * symbol not administratively blocked. Freshness alone is explicitly not
   * sufficient - see executionBlockReasonFor.
   */
  getExecutableTick(symbol: string, now = Date.now()): CanonicalMarketTick | undefined {
    const decorated = this.getDisplayTick(symbol, now);
    if (!decorated || !decorated.executionEligible) return undefined;
    return decorated;
  }

  /** Why execution is refused, for error messages and telemetry. */
  getExecutionBlockReason(symbol: string, now = Date.now()): ExecutionBlockReason | undefined {
    const decorated = this.getDisplayTick(symbol, now);
    if (!decorated) return 'NO_TICK';
    return decorated.executionBlockReason;
  }

  /** Bars a symbol from execution - used when broker metadata critically contradicts our own spec. */
  blockExecution(symbol: string, blocked: boolean): void {
    if (blocked) this.executionBlocked.add(symbol);
    else this.executionBlocked.delete(symbol);
  }

  isExecutionBlocked(symbol: string): boolean {
    return this.executionBlocked.has(symbol);
  }

  getAllTicks(now = Date.now()): CanonicalMarketTick[] {
    return [...this.ticks.keys()].map((s) => this.getTick(s, now)!).filter(Boolean);
  }

  getStats(): AuthorityStats {
    return { ...this.stats, rejectionsByReason: { ...this.stats.rejectionsByReason } };
  }

  /** Test/ops hook - clears cached prices without disturbing provider health. */
  reset(): void {
    this.ticks.clear();
    this.sequences.clear();
    this.stats = { accepted: 0, rejected: 0, rejectionsByReason: {} };
  }
}
