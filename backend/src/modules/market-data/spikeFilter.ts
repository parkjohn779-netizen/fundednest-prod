import { Quote, SymbolSpec } from './types';

/** Largest single-tick move in the mid price accepted without confirmation. Wide enough for real news moves, narrow enough to stop a bad print. */
const MAX_TICK_MOVE: Record<SymbolSpec['category'], number> = {
  forex: 0.01,
  metal: 0.02,
  crypto: 0.05,
};

/** A genuine gap keeps printing near the new level, so this many agreeing ticks make it real. A one-off bad print never gets there. */
const TICKS_TO_CONFIRM = 3;
const CONFIRM_TOLERANCE = 0.002;

const mid = (quote: Quote): number => (quote.bid + quote.ask) / 2;
const moveBetween = (from: number, to: number): number => Math.abs(to - from) / from;

/**
 * Stops a bad print before it can breach an account or fill a take profit at
 * a price that never traded. Both of those are irreversible, so a real gap is
 * held for a few ticks rather than letting one bad tick through.
 */
export class QuoteSpikeFilter {
  private accepted = new Map<string, Quote>();
  private suspect = new Map<string, { mid: number; ticks: number }>();

  accept(quote: Quote, category: SymbolSpec['category']): boolean {
    const last = this.accepted.get(quote.symbol);
    const price = mid(quote);

    if (!last || moveBetween(mid(last), price) <= MAX_TICK_MOVE[category]) return this.take(quote);

    const held = this.suspect.get(quote.symbol);
    const ticks = held && moveBetween(held.mid, price) <= CONFIRM_TOLERANCE ? held.ticks + 1 : 1;
    if (ticks >= TICKS_TO_CONFIRM) return this.take(quote);

    this.suspect.set(quote.symbol, { mid: price, ticks });
    return false;
  }

  /** The last good quote while a suspect price is on hold. Providers cache every tick they receive, so readers need this to avoid the suspect one. */
  heldQuote(symbol: string): Quote | undefined {
    return this.suspect.has(symbol) ? this.accepted.get(symbol) : undefined;
  }

  private take(quote: Quote): true {
    this.accepted.set(quote.symbol, quote);
    this.suspect.delete(quote.symbol);
    return true;
  }
}
