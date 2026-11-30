import { getSymbolSpec } from '../symbols';
import { SymbolSpec } from '../types';
import { isMarketOpenForCategory } from '../marketHours';
import { CanonicalMarketTick, TickStatus, TickRejection, MarketStatus, DELAYED_TICK_AGE_MS } from './types';
import { MAX_QUOTE_AGE_MS, MAX_QUOTE_AGE_MS_CRYPTO } from '../quoteFreshness';

export interface RawTick {
  symbol: string;
  bid: number;
  ask: number;
  provider: string;
  providerTimestamp?: number;
  receivedAt: number;
}

export interface ValidationContext {
  providerEpoch: number;
  /** Last accepted tick for this symbol, for duplicate/out-of-order detection. */
  previous?: CanonicalMarketTick;
  nextSequence: number;
  now?: number;
}

export type ValidationResult =
  | { accepted: true; tick: CanonicalMarketTick }
  | { accepted: false; rejection: TickRejection };

/** The platform's execution-staleness threshold for a symbol. Exported so callers can evaluate age against an injected clock rather than the wall clock. */
export function maxAgeFor(symbol: string): number {
  try {
    return getSymbolSpec(symbol).category === 'crypto' ? MAX_QUOTE_AGE_MS_CRYPTO : MAX_QUOTE_AGE_MS;
  } catch {
    return MAX_QUOTE_AGE_MS;
  }
}

function delayedAgeFor(symbol: string): number {
  try {
    const category = getSymbolSpec(symbol).category;
    return DELAYED_TICK_AGE_MS[category] ?? DELAYED_TICK_AGE_MS.forex;
  } catch {
    return DELAYED_TICK_AGE_MS.forex;
  }
}

/**
 * Session state for a symbol at an instant.
 *
 * Delegates to marketHours.isMarketOpenForCategory, which is the platform's
 * single existing source of session truth (and itself reuses the rule
 * engine's weekend window). Deliberately NOT a second schedule: two
 * definitions of "is the market open" that could drift apart is exactly how
 * the execution gate and the breach engine end up disagreeing.
 *
 * UNKNOWN is returned for a symbol with no spec rather than guessing OPEN -
 * an instrument we cannot classify must not become executable by default.
 */
export function resolveMarketStatus(symbol: string, now: number): MarketStatus {
  let category: SymbolSpec['category'];
  try {
    category = getSymbolSpec(symbol).category;
  } catch {
    return 'UNKNOWN';
  }
  return isMarketOpenForCategory(category, new Date(now)) ? 'OPEN' : 'CLOSED';
}

/** Classifies freshness. OFFLINE is reserved for "no tick at all", which is why it is never produced from a tick we just received. */
export function classifyFreshness(symbol: string, ageMs: number): TickStatus {
  if (ageMs > maxAgeFor(symbol)) return 'STALE';
  if (ageMs > delayedAgeFor(symbol)) return 'DELAYED';
  return 'LIVE';
}

/**
 * Validates and normalizes one raw provider tick into canonical form.
 *
 * Rejections are deliberately explicit and typed rather than a silent
 * `return undefined`: an operator investigating "why did this symbol stop
 * updating" needs to distinguish a crossed book from a stale epoch from a
 * symbol the platform doesn't know about.
 */
export function validateTick(raw: RawTick, ctx: ValidationContext): ValidationResult {
  const now = ctx.now ?? Date.now();
  const reject = (reason: TickRejection['reason'], detail?: string): ValidationResult => ({
    accepted: false,
    rejection: { reason, provider: raw.provider, symbol: raw.symbol, detail },
  });

  // Unknown symbol: the platform has no spec for it, so no downstream
  // consumer could price it correctly even if we passed it through.
  try {
    getSymbolSpec(raw.symbol);
  } catch {
    return reject('UNKNOWN_SYMBOL');
  }

  if (!Number.isFinite(raw.bid) || !Number.isFinite(raw.ask) || raw.bid <= 0 || raw.ask <= 0) {
    return reject('MALFORMED', `bid=${raw.bid} ask=${raw.ask}`);
  }
  // A crossed book (bid above ask) is never a tradeable quote - it is a
  // provider glitch, and executing against it would hand out free money.
  if (raw.bid > raw.ask) {
    return reject('CROSSED_BOOK', `bid=${raw.bid} ask=${raw.ask}`);
  }
  // A zero spread is not a tradeable market for forex or metals. It means a
  // round trip costs nothing, so a trader could open and immediately close
  // for free and repeat without limit - the platform would be handing out
  // risk-free optionality on every tick.
  //
  // This is not hypothetical: a live 5-minute sample of the MetaApi feed on
  // 2026-08-17 showed bid == ask on the MEDIAN tick for EURUSD, GBPUSD,
  // USDJPY, AUDUSD, XAUUSD and BTCUSD. isSaneQuote permits bid <= ask, so
  // without this those quotes would have reached execution intact had that
  // provider ever been promoted. Crypto is exempt because genuinely
  // zero-spread books do occur on some venues.
  if (raw.bid === raw.ask) {
    let category: SymbolSpec['category'] | undefined;
    try {
      category = getSymbolSpec(raw.symbol).category;
    } catch {
      category = undefined;
    }
    if (category !== 'crypto') {
      return reject('ZERO_SPREAD', `bid == ask == ${raw.bid}`);
    }
  }

  const previous = ctx.previous;
  if (previous) {
    // Epoch fencing: a tick produced under an older authority epoch is a
    // straggler from a provider that has since been demoted. Accepting it
    // would let stale data overwrite the newer authoritative feed.
    if (ctx.providerEpoch < previous.providerEpoch) {
      return reject('STALE_EPOCH', `tick epoch ${ctx.providerEpoch} < current ${previous.providerEpoch}`);
    }
    // Within the same epoch and provider, a tick timestamped before the one
    // we already hold arrived out of order and must not regress state.
    if (
      ctx.providerEpoch === previous.providerEpoch &&
      raw.provider === previous.provider &&
      raw.providerTimestamp !== undefined &&
      previous.providerTimestamp !== undefined &&
      raw.providerTimestamp < previous.providerTimestamp
    ) {
      return reject('OUT_OF_ORDER', `providerTs ${raw.providerTimestamp} < ${previous.providerTimestamp}`);
    }
  }

  const providerTimestamp = raw.providerTimestamp;
  // Age is measured from the provider's own timestamp where it publishes a
  // trustworthy one, otherwise from arrival. Arrival-based age can only ever
  // understate staleness, so this is the conservative direction only when a
  // provider timestamp genuinely exists.
  const basis = providerTimestamp ?? raw.receivedAt;
  const freshnessMs = Math.max(0, now - basis);

  return {
    accepted: true,
    tick: {
      symbol: raw.symbol,
      bid: raw.bid,
      ask: raw.ask,
      mid: (raw.bid + raw.ask) / 2,
      provider: raw.provider,
      providerEpoch: ctx.providerEpoch,
      providerTimestamp,
      receivedAt: raw.receivedAt,
      normalizedAt: now,
      sequence: ctx.nextSequence,
      freshnessMs,
      quoteAgeMs: freshnessMs,
      status: classifyFreshness(raw.symbol, freshnessMs),
      // Placeholders. Both are session- and clock-dependent, so the
      // authority recomputes them on every READ - see PriceAuthority.decorate.
      // Storing a frozen answer here is precisely the bug this design
      // exists to prevent: a tick accepted while the market was open must
      // not still claim to be executable after it closes.
      marketStatus: 'UNKNOWN',
      executionEligible: false,
    },
  };
}
