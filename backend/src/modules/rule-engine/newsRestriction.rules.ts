import { NewsEvent } from './types';

export interface NewsRestrictionResult {
  restricted: boolean;
  event?: NewsEvent;
}

/**
 * Blocks order placement within `bufferMinutes` before or after any
 * high-impact news event for the traded symbol.
 */
export function checkNewsRestriction(
  orderTimeMs: number,
  events: NewsEvent[],
  bufferMinutes: number,
): NewsRestrictionResult {
  const bufferMs = bufferMinutes * 60 * 1000;

  const blockingEvent = events.find(
    (event) => event.impact === 'high' && Math.abs(orderTimeMs - event.timestamp) <= bufferMs,
  );

  return { restricted: Boolean(blockingEvent), event: blockingEvent };
}
