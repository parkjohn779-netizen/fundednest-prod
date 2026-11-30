import { getSymbolSpec } from '../symbols';

export interface TransitionQuote {
  symbol: string;
  bid: number;
  ask: number;
  timestamp: number;
}

export type TransitionVerdict = 'SAFE' | 'FAILOVER_PRICE_VALIDATION_REQUIRED';

export interface TransitionCheck {
  symbol: string;
  verdict: TransitionVerdict;
  reason?:
    | 'EXTREME_BID_DIVERGENCE'
    | 'EXTREME_ASK_DIVERGENCE'
    | 'CROSSED_MARKET'
    | 'NON_POSITIVE_PRICE'
    | 'IMPOSSIBLE_SPREAD'
    | 'TIMESTAMP_REGRESSION';
  detail?: string;
}

export interface TransitionResult {
  verdict: TransitionVerdict;
  checks: TransitionCheck[];
  blockedSymbols: string[];
}

/**
 * Maximum tolerated price divergence between an outgoing and incoming
 * provider, per asset class, as a fraction of price.
 *
 * These are asset-class aware rather than one universal percentage because
 * a 0.5% jump means completely different things on EURUSD (impossible
 * outside a flash event) and on BTCUSD (an ordinary minute). A single
 * global tolerance would either wave through nonsense on FX or block every
 * legitimate crypto failover.
 */
export const DIVERGENCE_TOLERANCE: Record<string, number> = {
  forex: 0.002, // 20 pips on a 1.10 pair
  metal: 0.005, // gold moves faster than FX but not 0.5% between two live feeds
  crypto: 0.02,
};

/** Spread wider than this fraction of price is not a real quote for the asset class. */
export const MAX_PLAUSIBLE_SPREAD: Record<string, number> = {
  forex: 0.005,
  metal: 0.01,
  crypto: 0.03,
};

function categoryOf(symbol: string): string {
  try {
    return getSymbolSpec(symbol).category;
  } catch {
    return 'forex';
  }
}

/**
 * Validates that switching authority from `outgoing` to `incoming` would not
 * introduce an obviously invalid or discontinuous price.
 *
 * This exists because a failover is exactly the moment a bad price does the
 * most damage: every open position is marked against the new feed at once,
 * so a single garbage quote can trigger mass SL/TP hits or a phantom
 * drawdown breach across the whole book simultaneously. When continuity
 * cannot be established we FAIL CLOSED - the transition is withheld and
 * flagged FAILOVER_PRICE_VALIDATION_REQUIRED for an operator, rather than
 * silently repricing everyone against a suspect feed.
 */
export function validateProviderTransition(
  outgoing: Map<string, TransitionQuote>,
  incoming: Map<string, TransitionQuote>,
): TransitionResult {
  const checks: TransitionCheck[] = [];

  for (const [symbol, next] of incoming) {
    const category = categoryOf(symbol);

    // Absolute sanity first - these are invalid regardless of what the
    // outgoing provider said.
    if (!Number.isFinite(next.bid) || !Number.isFinite(next.ask) || next.bid <= 0 || next.ask <= 0) {
      checks.push({ symbol, verdict: 'FAILOVER_PRICE_VALIDATION_REQUIRED', reason: 'NON_POSITIVE_PRICE', detail: `bid=${next.bid} ask=${next.ask}` });
      continue;
    }
    if (next.bid > next.ask) {
      checks.push({ symbol, verdict: 'FAILOVER_PRICE_VALIDATION_REQUIRED', reason: 'CROSSED_MARKET', detail: `bid=${next.bid} ask=${next.ask}` });
      continue;
    }
    const spreadFraction = (next.ask - next.bid) / next.bid;
    if (spreadFraction > (MAX_PLAUSIBLE_SPREAD[category] ?? MAX_PLAUSIBLE_SPREAD.forex)) {
      checks.push({ symbol, verdict: 'FAILOVER_PRICE_VALIDATION_REQUIRED', reason: 'IMPOSSIBLE_SPREAD', detail: `${(spreadFraction * 100).toFixed(3)}% of price` });
      continue;
    }

    // Continuity against the outgoing provider, where we have a reference.
    const prev = outgoing.get(symbol);
    if (!prev) {
      // No prior price for this symbol is not a discontinuity - there is
      // simply nothing to be discontinuous with.
      checks.push({ symbol, verdict: 'SAFE' });
      continue;
    }

    if (next.timestamp < prev.timestamp) {
      checks.push({ symbol, verdict: 'FAILOVER_PRICE_VALIDATION_REQUIRED', reason: 'TIMESTAMP_REGRESSION', detail: `${next.timestamp} < ${prev.timestamp}` });
      continue;
    }

    const tolerance = DIVERGENCE_TOLERANCE[category] ?? DIVERGENCE_TOLERANCE.forex;
    const bidDiv = Math.abs(next.bid - prev.bid) / prev.bid;
    const askDiv = Math.abs(next.ask - prev.ask) / prev.ask;

    if (bidDiv > tolerance) {
      checks.push({ symbol, verdict: 'FAILOVER_PRICE_VALIDATION_REQUIRED', reason: 'EXTREME_BID_DIVERGENCE', detail: `${(bidDiv * 100).toFixed(3)}% vs tolerance ${(tolerance * 100).toFixed(3)}%` });
      continue;
    }
    if (askDiv > tolerance) {
      checks.push({ symbol, verdict: 'FAILOVER_PRICE_VALIDATION_REQUIRED', reason: 'EXTREME_ASK_DIVERGENCE', detail: `${(askDiv * 100).toFixed(3)}% vs tolerance ${(tolerance * 100).toFixed(3)}%` });
      continue;
    }

    checks.push({ symbol, verdict: 'SAFE' });
  }

  const blockedSymbols = checks.filter((c) => c.verdict !== 'SAFE').map((c) => c.symbol);
  return {
    verdict: blockedSymbols.length > 0 ? 'FAILOVER_PRICE_VALIDATION_REQUIRED' : 'SAFE',
    checks,
    blockedSymbols,
  };
}
