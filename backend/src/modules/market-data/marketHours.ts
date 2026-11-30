import { SymbolSpec } from './types';
import { isWeekendWindow } from '../rule-engine/weekendHolding.rules';

/**
 * Whether a symbol's category is actually trading at `at`. Crypto trades
 * 24/7; forex and metals close for the weekend on the same schedule the
 * rule engine already uses for the weekend-holding restriction (Friday
 * 21:00 UTC through Sunday 22:00 UTC) - reusing `isWeekendWindow` rather
 * than re-deriving the same close/open hours keeps one definition of
 * "the forex week" instead of two that could drift apart.
 */
export function isMarketOpenForCategory(category: SymbolSpec['category'], at: Date): boolean {
  if (category === 'crypto') return true;
  return !isWeekendWindow(at);
}
