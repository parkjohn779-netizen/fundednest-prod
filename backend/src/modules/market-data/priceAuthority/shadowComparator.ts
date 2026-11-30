import { Quote } from '../types';
import { CanonicalMarketTick, MarketStatus } from './types';

/**
 * How a single legacy-vs-authority observation is accounted for.
 *
 * The taxonomy exists so that "we are not identical" can be separated from
 * "we do not understand why we are not identical". Only the latter blocks
 * the migration. Collapsing them would either stall the rollout forever on
 * known-benign weekend differences, or - far worse - let a real pricing
 * divergence hide inside a bucket everyone has learned to ignore.
 */
export type ComparisonOutcome =
  | 'MATCH'
  | 'EXPLAINED_MARKET_CLOSED'
  | 'LEGACY_ONLY_MARKET_CLOSED'
  | 'EXPECTED_STATE_DIFFERENCE'
  | 'UNEXPLAINED_DIVERGENCE';

export interface ComparisonRecord {
  symbol: string;
  outcome: ComparisonOutcome;
  reason: string;
  marketStatus: MarketStatus;
  legacy: { bid: number; ask: number; mid: number; ageMs: number; executable: boolean } | null;
  authority: { bid: number; ask: number; mid: number; ageMs: number; executable: boolean; status: string } | null;
  at: number;
}

export interface ShadowStats {
  comparisons: number;
  exactMatches: number;
  explainedDifferences: number;
  unexplainedDifferences: number;
  byOutcome: Record<ComparisonOutcome, number>;
  /** Unexplained records only, capped - these are the ones that must be read. */
  unexplained: ComparisonRecord[];
  /** Symbols currently contributing unexplained divergence. */
  unexplainedSymbols: string[];
  startedAt: number;
}

const MAX_RETAINED = 50;

const EMPTY_OUTCOMES: Record<ComparisonOutcome, number> = {
  MATCH: 0,
  EXPLAINED_MARKET_CLOSED: 0,
  LEGACY_ONLY_MARKET_CLOSED: 0,
  EXPECTED_STATE_DIFFERENCE: 0,
  UNEXPLAINED_DIVERGENCE: 0,
};

export interface ComparisonInput {
  symbol: string;
  legacyDisplay: Quote | undefined;
  authorityDisplay: CanonicalMarketTick | undefined;
  legacyExecutable: Quote | undefined;
  authorityExecutable: CanonicalMarketTick | undefined;
  marketStatus: MarketStatus;
  now: number;
}

/**
 * Runs the new PriceAuthority path alongside the existing production path
 * and accounts for every disagreement.
 *
 * The migration is only safe if the same upstream tick produces the same
 * observable behavior through both paths. Rather than reasoning about that,
 * this measures it continuously in production while the legacy path remains
 * authoritative - so the switch is made on evidence, and anything not
 * understood stays visible instead of being normalized away.
 */
export class ShadowComparator {
  private stats: ShadowStats = this.empty();

  private empty(): ShadowStats {
    return {
      comparisons: 0,
      exactMatches: 0,
      explainedDifferences: 0,
      unexplainedDifferences: 0,
      byOutcome: { ...EMPTY_OUTCOMES },
      unexplained: [],
      unexplainedSymbols: [],
      startedAt: Date.now(),
    };
  }

  compare(input: ComparisonInput): ComparisonRecord {
    const { symbol, legacyDisplay, authorityDisplay, legacyExecutable, authorityExecutable, marketStatus, now } = input;

    const legacy = legacyDisplay
      ? {
          bid: legacyDisplay.bid,
          ask: legacyDisplay.ask,
          mid: (legacyDisplay.bid + legacyDisplay.ask) / 2,
          ageMs: now - legacyDisplay.timestamp,
          executable: Boolean(legacyExecutable),
        }
      : null;
    const authority = authorityDisplay
      ? {
          bid: authorityDisplay.bid,
          ask: authorityDisplay.ask,
          mid: authorityDisplay.mid,
          ageMs: authorityDisplay.quoteAgeMs,
          executable: Boolean(authorityExecutable),
          status: authorityDisplay.status,
        }
      : null;

    const { outcome, reason } = this.classify(input, Boolean(legacy), Boolean(authority));

    const record: ComparisonRecord = { symbol, outcome, reason, marketStatus, legacy, authority, at: now };
    this.record(record);
    return record;
  }

  private classify(
    input: ComparisonInput,
    hasLegacy: boolean,
    hasAuthority: boolean,
  ): { outcome: ComparisonOutcome; reason: string } {
    return classifyShadowOutcome(input, hasLegacy, hasAuthority);
  }

  private record(rec: ComparisonRecord): void {
    this.stats.comparisons++;
    this.stats.byOutcome[rec.outcome]++;

    if (rec.outcome === 'MATCH') {
      this.stats.exactMatches++;
      return;
    }
    if (rec.outcome === 'UNEXPLAINED_DIVERGENCE') {
      this.stats.unexplainedDifferences++;
      this.stats.unexplained.push(rec);
      if (this.stats.unexplained.length > MAX_RETAINED) this.stats.unexplained.shift();
      if (!this.stats.unexplainedSymbols.includes(rec.symbol)) this.stats.unexplainedSymbols.push(rec.symbol);
      return;
    }
    this.stats.explainedDifferences++;
  }

  getStats(): ShadowStats {
    return {
      ...this.stats,
      byOutcome: { ...this.stats.byOutcome },
      unexplained: [...this.stats.unexplained],
      unexplainedSymbols: [...this.stats.unexplainedSymbols],
    };
  }

  reset(): void {
    this.stats = this.empty();
  }
}

/**
 * The single classifier, exported so the live shadow comparison and the
 * admin panel grade a difference identically. Two copies of this logic is
 * how a panel ends up showing "all clear" while the comparator counts
 * unexplained divergences.
 */
export function classifyShadowOutcome(
  input: ComparisonInput,
  hasLegacy = Boolean(input.legacyDisplay),
  hasAuthority = Boolean(input.authorityDisplay),
): { outcome: ComparisonOutcome; reason: string } {
    const { legacyDisplay, authorityDisplay, legacyExecutable, authorityExecutable, marketStatus } = input;
    const closed = marketStatus !== 'OPEN';

    if (!hasLegacy && !hasAuthority) {
      return { outcome: 'MATCH', reason: 'neither path holds a price' };
    }

    // Presence differences.
    if (hasLegacy && !hasAuthority) {
      return closed
        ? {
            outcome: 'LEGACY_ONLY_MARKET_CLOSED',
            reason: 'legacy serves the provider cache while the session is shut and the authority holds no tick yet',
          }
        : { outcome: 'UNEXPLAINED_DIVERGENCE', reason: 'legacy has a price and the authority has none while the market is OPEN' };
    }
    if (!hasLegacy && hasAuthority) {
      return { outcome: 'UNEXPLAINED_DIVERGENCE', reason: 'the authority has a price the legacy path does not' };
    }

    // Both present - prices must be identical, always. There is no session
    // state in which the same upstream tick may produce different numbers.
    if (legacyDisplay!.bid !== authorityDisplay!.bid || legacyDisplay!.ask !== authorityDisplay!.ask) {
      return {
        outcome: 'UNEXPLAINED_DIVERGENCE',
        reason: `price mismatch legacy ${legacyDisplay!.bid}/${legacyDisplay!.ask} vs authority ${authorityDisplay!.bid}/${authorityDisplay!.ask}`,
      };
    }

    // Execution eligibility may legitimately differ in exactly one direction
    // and for exactly one reason: the authority additionally requires the
    // session to be open, which the legacy path never checked. Right after a
    // close, legacy still permits execution for the remaining freshness
    // window. The authority refusing there is a deliberate correctness
    // improvement, not a defect - but it is recorded, not hidden.
    const legacyExec = Boolean(legacyExecutable);
    const authorityExec = Boolean(authorityExecutable);
    if (legacyExec !== authorityExec) {
      if (legacyExec && !authorityExec && closed) {
        return {
          outcome: 'EXPECTED_STATE_DIFFERENCE',
          reason: `authority refuses execution with ${authorityDisplay!.executionBlockReason ?? 'MARKET_CLOSED'} while legacy still allows it on freshness alone`,
        };
      }
      return {
        outcome: 'UNEXPLAINED_DIVERGENCE',
        reason: `execution eligibility differs (legacy=${legacyExec} authority=${authorityExec}) with market ${marketStatus}`,
      };
    }

    if (closed) {
      return { outcome: 'EXPLAINED_MARKET_CLOSED', reason: 'both paths agree, session shut' };
    }
    return { outcome: 'MATCH', reason: 'identical' };
}
