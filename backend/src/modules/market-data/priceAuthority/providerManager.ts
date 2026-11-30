import { ProviderHealth, ProviderState } from './types';

export interface ProviderManagerConfig {
  /** Provider names in descending priority. Index 0 is the preferred primary. */
  priority: string[];
  /** No tick within this window demotes a connected provider to STALE. */
  staleAfterMs: number;
  /** A demoted provider must stay continuously healthy this long before it may be promoted back. Prevents flapping. */
  recoveryHysteresisMs: number;
  /** Fraction of expected symbols that must be ticking for a provider to count as healthy. */
  minCoverageRatio: number;
  /**
   * Grace period after connecting during which the coverage gate is NOT
   * enforced. A provider streams its symbols one at a time, so for the first
   * moments after connecting its coverage is legitimately near zero. Without
   * this window a freshly connected provider is DEGRADED - and therefore
   * ineligible for primary - until a full round of symbols has arrived,
   * which means every tick in that window is dropped and the platform has no
   * price at all right after a deploy.
   */
  coverageGraceMs: number;
  /** Errors within the health window above which a provider is DEGRADED. */
  maxErrors: number;
}

export const DEFAULT_CONFIG: ProviderManagerConfig = {
  priority: [],
  staleAfterMs: 20_000,
  // Two minutes of continuous health before a recovered provider may retake
  // primary. Long enough that a flapping upstream cannot oscillate the
  // authoritative feed, short enough that a genuine recovery is picked up
  // within one trading minute or two.
  recoveryHysteresisMs: 120_000,
  minCoverageRatio: 0.8,
  coverageGraceMs: 60_000,
  maxErrors: 10,
};

interface InternalState {
  name: string;
  state: ProviderState;
  epoch: number;
  connected: boolean;
  lastTickAt: number | null;
  ticksReceived: number;
  ticksRejected: number;
  errorCount: number;
  symbolsSeen: Set<string>;
  symbolsExpected: number;
  healthySinceMs: number | null;
  connectedSinceMs: number | null;
}

/**
 * Owns provider lifecycle and decides which provider is authoritative.
 *
 * Two properties matter most and are both enforced here rather than left to
 * callers:
 *
 *  - Every change of authoritative provider increments a monotonic EPOCH.
 *    Ticks are stamped with the epoch in force when accepted, so a straggler
 *    from a demoted provider can be fenced off instead of overwriting newer
 *    state during a failover race.
 *
 *  - A recovered provider does not retake primary on its first good tick.
 *    It must stay continuously healthy for the hysteresis window, so a
 *    flapping upstream cannot oscillate the feed the whole platform prices
 *    against.
 *
 * Deliberately pure and clock-injectable: promotion/demotion is a
 * deterministic function of observed health, so it is fully testable without
 * real timers or a live provider.
 */
export class ProviderManager {
  private readonly config: ProviderManagerConfig;
  private providers = new Map<string, InternalState>();
  private activeProvider: string | null = null;
  private epoch = 0;

  constructor(config: Partial<ProviderManagerConfig> & { priority: string[] }) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    for (const name of this.config.priority) {
      this.providers.set(name, {
        name,
        state: 'OFFLINE',
        epoch: 0,
        connected: false,
        lastTickAt: null,
        ticksReceived: 0,
        ticksRejected: 0,
        errorCount: 0,
        symbolsSeen: new Set(),
        symbolsExpected: 0,
        healthySinceMs: null,
        connectedSinceMs: null,
      });
    }
  }

  get currentEpoch(): number {
    return this.epoch;
  }

  get active(): string | null {
    return this.activeProvider;
  }

  isAuthoritative(provider: string): boolean {
    return this.activeProvider === provider;
  }

  setExpectedSymbols(provider: string, count: number): void {
    const p = this.providers.get(provider);
    if (p) p.symbolsExpected = count;
  }

  setConnected(provider: string, connected: boolean, now = Date.now()): void {
    const p = this.providers.get(provider);
    if (!p) return;
    const wasConnected = p.connected;
    p.connected = connected;
    if (!connected) {
      p.state = 'OFFLINE';
      p.healthySinceMs = null;
      p.connectedSinceMs = null;
      // A reconnect re-enumerates symbols from scratch, so the observed
      // coverage from the previous session says nothing about this one.
      p.symbolsSeen.clear();
    } else if (!wasConnected) {
      p.connectedSinceMs = now;
    }
    this.reevaluate(now);
  }

  recordTick(provider: string, symbol: string, now = Date.now()): void {
    const p = this.providers.get(provider);
    if (!p) return;
    p.ticksReceived++;
    p.lastTickAt = now;
    p.symbolsSeen.add(symbol);
    this.reevaluate(now);
  }

  recordRejection(provider: string): void {
    const p = this.providers.get(provider);
    if (p) p.ticksRejected++;
  }

  recordError(provider: string, now = Date.now()): void {
    const p = this.providers.get(provider);
    if (!p) return;
    p.errorCount++;
    // An error breaks the continuous-health streak, so hysteresis restarts
    // from zero rather than counting time that included failures.
    p.healthySinceMs = null;
    this.reevaluate(now);
  }

  /** Health as a function of observed state only - no side effects, so it can be called freely. */
  private computeState(p: InternalState, now: number): ProviderState {
    if (!p.connected) return 'OFFLINE';
    if (p.lastTickAt === null) return 'DEGRADED';
    if (now - p.lastTickAt > this.config.staleAfterMs) return 'STALE';
    if (p.errorCount > this.config.maxErrors) return 'DEGRADED';
    // Coverage is only meaningful once the provider has had time to stream
    // its full symbol list; inside the grace window a low ratio means "still
    // warming up", not "broken".
    const pastCoverageGrace = p.connectedSinceMs !== null && now - p.connectedSinceMs >= this.config.coverageGraceMs;
    if (pastCoverageGrace && p.symbolsExpected > 0 && p.symbolsSeen.size / p.symbolsExpected < this.config.minCoverageRatio) {
      return 'DEGRADED';
    }
    return 'HEALTHY';
  }

  private isEligibleForPrimary(p: InternalState, now: number): boolean {
    if (this.computeState(p, now) !== 'HEALTHY') return false;
    // Never held primary before: no hysteresis to serve, promote as soon as
    // it is healthy (this is the cold-start path).
    if (p.epoch === 0) return true;
    // Previously demoted: require a continuous healthy streak.
    return p.healthySinceMs !== null && now - p.healthySinceMs >= this.config.recoveryHysteresisMs;
  }

  /** Recomputes every provider's state and promotes/demotes deterministically. */
  reevaluate(now = Date.now()): void {
    for (const p of this.providers.values()) {
      const state = this.computeState(p, now);

      // Maintain the continuous-health streak used by hysteresis.
      if (state === 'HEALTHY') {
        if (p.healthySinceMs === null) p.healthySinceMs = now;
      } else {
        p.healthySinceMs = null;
      }

      // A provider that is healthy but not yet past hysteresis is RECOVERING
      // - visibly distinct from HEALTHY so operators can see it is waiting.
      if (state === 'HEALTHY' && p.epoch > 0 && p.name !== this.activeProvider && !this.isEligibleForPrimary(p, now)) {
        p.state = 'RECOVERING';
      } else {
        p.state = state;
      }
    }

    const current = this.activeProvider ? this.providers.get(this.activeProvider) : undefined;
    const currentStillGood = current ? this.computeState(current, now) === 'HEALTHY' : false;

    if (currentStillGood) {
      // Higher-priority provider may reclaim primary, but only after
      // satisfying hysteresis - otherwise a flapping preferred provider
      // would repeatedly steal the feed back.
      const currentRank = this.config.priority.indexOf(this.activeProvider as string);
      for (let rank = 0; rank < currentRank; rank++) {
        const candidate = this.providers.get(this.config.priority[rank]);
        if (candidate && this.isEligibleForPrimary(candidate, now)) {
          this.promote(candidate, now);
          return;
        }
      }
      if (current) current.state = 'HEALTHY';
      return;
    }

    // Current provider is unusable (or there is none): mark the intent to
    // fail over, then take the best eligible candidate in priority order.
    if (current && current.state !== 'OFFLINE') current.state = 'FAILOVER_PENDING';

    for (const name of this.config.priority) {
      const candidate = this.providers.get(name);
      if (!candidate || candidate.name === this.activeProvider) continue;
      if (this.isEligibleForPrimary(candidate, now)) {
        this.promote(candidate, now);
        return;
      }
    }
  }

  private promote(candidate: InternalState, now: number): void {
    const previous = this.activeProvider ? this.providers.get(this.activeProvider) : undefined;
    if (previous && previous.name !== candidate.name) {
      // Demoted but still connected and ticking = a usable standby.
      previous.state = this.computeState(previous, now) === 'HEALTHY' ? 'SECONDARY_ACTIVE' : previous.state;
    }

    // Monotonic epoch bump is what makes late ticks from `previous` fenceable.
    this.epoch++;
    candidate.epoch = this.epoch;
    candidate.state = 'HEALTHY';
    this.activeProvider = candidate.name;
  }

  healthScore(provider: string, now = Date.now()): number {
    const p = this.providers.get(provider);
    if (!p) return 0;
    if (!p.connected) return 0;

    const freshness = p.lastTickAt === null ? 0 : Math.max(0, 1 - (now - p.lastTickAt) / this.config.staleAfterMs);
    const coverage = p.symbolsExpected > 0 ? Math.min(1, p.symbolsSeen.size / p.symbolsExpected) : 1;
    const errorPenalty = Math.max(0, 1 - p.errorCount / Math.max(1, this.config.maxErrors));
    const rejectionRatio = p.ticksReceived > 0 ? p.ticksRejected / p.ticksReceived : 0;
    const integrity = Math.max(0, 1 - rejectionRatio);

    return Math.round((freshness * 40 + coverage * 30 + errorPenalty * 15 + integrity * 15));
  }

  snapshot(now = Date.now()): ProviderHealth[] {
    return this.config.priority.map((name) => {
      const p = this.providers.get(name)!;
      return {
        provider: name,
        state: p.state,
        epoch: p.epoch,
        connected: p.connected,
        lastTickAt: p.lastTickAt,
        lastTickAgeMs: p.lastTickAt === null ? null : now - p.lastTickAt,
        ticksReceived: p.ticksReceived,
        ticksRejected: p.ticksRejected,
        symbolsCovered: p.symbolsSeen.size,
        symbolsExpected: p.symbolsExpected,
        errorCount: p.errorCount,
        healthySinceMs: p.healthySinceMs,
        connectedSinceMs: p.connectedSinceMs,
        healthScore: this.healthScore(name, now),
      };
    });
  }
}
