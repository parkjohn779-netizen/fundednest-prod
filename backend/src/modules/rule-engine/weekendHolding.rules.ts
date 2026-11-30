const FRIDAY = 5;
const SATURDAY = 6;
const SUNDAY = 0;
const MARKET_CLOSE_HOUR_UTC = 21; // 21:00 UTC Friday ~ NY 5pm close
const MARKET_OPEN_HOUR_UTC = 22; // 22:00 UTC Sunday ~ Sydney open

export function isWeekendWindow(date: Date): boolean {
  const day = date.getUTCDay();
  const hour = date.getUTCHours();

  if (day === SATURDAY) return true;
  if (day === FRIDAY && hour >= MARKET_CLOSE_HOUR_UTC) return true;
  if (day === SUNDAY && hour < MARKET_OPEN_HOUR_UTC) return true;
  return false;
}

/**
 * A position violates the weekend-holding restriction if it is (or was)
 * still open at the moment the weekend window begins.
 */
export function isWeekendHoldingViolation(openedAt: Date, stillOpenAt: Date, weekendHoldingAllowed: boolean): boolean {
  if (weekendHoldingAllowed) return false;
  if (stillOpenAt <= openedAt) return false;
  return isWeekendWindow(stillOpenAt);
}
