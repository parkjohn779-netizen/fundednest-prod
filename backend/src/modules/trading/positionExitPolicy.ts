import { AppError } from '../../common/errors/AppError';

/** 0.1% of the entry price: about 11 pips on EURUSD. Close enough to be an exit on demand, far enough not to catch a real target. */
const MIN_EXIT_DISTANCE_DURING_HOLD = 0.001;

/** Seconds left in the hold window, or 0 if it has passed or doesn't apply. */
function holdSecondsRemaining(position: { openedAt?: Date | null }, ruleSet: { minimumHoldingSeconds?: number }, now: number): number {
  const minSeconds = ruleSet.minimumHoldingSeconds;
  if (!minSeconds || minSeconds <= 0 || !position.openedAt) return 0;
  return Math.max(0, Math.ceil((new Date(position.openedAt).getTime() + minSeconds * 1000 - now) / 1000));
}

/**
 * SL/TP fills stay exempt from the holding rule, so without this a trader
 * could leave at will by moving a take profit next to the price. Inside the
 * window a modify can't place an exit that close. Adding a normal target right
 * after opening is fine, and so is a stop that only limits a loss: nobody
 * should be blocked from reducing risk.
 */
export function assertExitNotTightenedDuringHold(
  position: { side: 'buy' | 'sell'; openedAt?: Date | null; openPrice?: number; takeProfit?: number; stopLoss?: number },
  ruleSet: { minimumHoldingSeconds?: number },
  updates: { stopLoss?: number | null; takeProfit?: number | null; trailingStopPips?: number | null },
  pipSize: number,
  now: number = Date.now(),
): void {
  const secondsRemaining = holdSecondsRemaining(position, ruleSet, now);
  if (secondsRemaining === 0) return;

  if (position.openPrice === undefined) return;
  const entry = position.openPrice;
  const minDistance = entry * MIN_EXIT_DISTANCE_DURING_HOLD;
  const isBuy = position.side === 'buy';
  const { takeProfit, stopLoss, trailingStopPips } = updates;

  const takeProfitTooClose = typeof takeProfit === 'number' && Math.abs(takeProfit - entry) < minDistance;
  const stopLocksProfit = typeof stopLoss === 'number' && (isBuy ? stopLoss >= entry : stopLoss <= entry);
  const trailTooClose = typeof trailingStopPips === 'number' && trailingStopPips * pipSize < minDistance;

  if (takeProfitTooClose || stopLocksProfit || trailTooClose) {
    throw new AppError(
      `Exit levels can't be tightened during the minimum holding period - try again in ${secondsRemaining}s`,
      400,
      'POSITION_MINIMUM_HOLDING_PERIOD_ACTIVE',
      { secondsRemaining, minimumHoldingSeconds: ruleSet.minimumHoldingSeconds },
    );
  }
}

/**
 * Central policy gate for USER-initiated position exits (full closes,
 * partial closes, bulk closes - anything a trader triggers themselves,
 * through any client: terminal UI, direct REST, or API-key trading).
 *
 * Mode A (hard restriction): a manual close before the account's
 * minimumHoldingSeconds is rejected outright with a structured payload the
 * client can render as a countdown. The rule is enforced HERE, in the
 * backend execution layer, precisely so no frontend manipulation, direct
 * API call, second device, or replay can sidestep it.
 *
 * What this gate deliberately does NOT cover - and must never cover - is
 * any system-initiated exit: stop loss, take profit, margin liquidation,
 * account-breach force-close, and admin closes all call the atomic close
 * core directly with their own closeReason and retain full authority to
 * close a position at ANY age. A trader must never be able to hide behind
 * the holding rule to dodge risk liquidation, and a legitimate SL/TP fill
 * inside the window is a system exit, not a rule violation.
 *
 * Partial-close bypasses are structurally impossible here: eligibility is
 * derived from the POSITION's own openedAt (the original open), and a
 * partial close routes through the same gate before any lot math happens -
 * "open 5 lots, instantly close 4.9, hold 0.1" fails on the first close.
 *
 * Accounts whose rule-set snapshot predates this rule have no
 * minimumHoldingSeconds field and are exempt: rule sets are versioned
 * per-account at purchase time and never retroactively tightened.
 */
export function assertMinimumHoldingSatisfied(
  position: { openedAt?: Date | null },
  ruleSet: { minimumHoldingSeconds?: number },
  now: number = Date.now(),
): void {
  const minSeconds = ruleSet.minimumHoldingSeconds;
  if (!minSeconds || minSeconds <= 0 || !position.openedAt) return;

  const openedAtMs = new Date(position.openedAt).getTime();
  const remainingMs = openedAtMs + minSeconds * 1000 - now;
  if (remainingMs <= 0) return;

  const secondsRemaining = Math.ceil(remainingMs / 1000);
  throw new AppError(
    `This account has a ${minSeconds}-second minimum holding period - this position can be closed in ${secondsRemaining}s`,
    400,
    'POSITION_MINIMUM_HOLDING_PERIOD_ACTIVE',
    {
      openedAt: new Date(openedAtMs).toISOString(),
      earliestCloseAt: new Date(openedAtMs + minSeconds * 1000).toISOString(),
      secondsRemaining,
      minimumHoldingSeconds: minSeconds,
    },
  );
}
