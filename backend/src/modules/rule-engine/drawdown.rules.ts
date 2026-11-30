export interface DrawdownCheckResult {
  breached: boolean;
  usedPercent: number;
  limitPercent: number;
  thresholdEquity: number;
}

/**
 * Daily loss is equity-based: measured against the equity recorded at the
 * start of the current trading day (server day boundary), not the account's
 * lifetime peak.
 */
export function checkDailyLoss(equity: number, dayStartEquity: number, dailyLossPercent: number): DrawdownCheckResult {
  const thresholdEquity = dayStartEquity * (1 - dailyLossPercent / 100);
  const loss = dayStartEquity - equity;
  const usedPercent = dayStartEquity > 0 ? (loss / dayStartEquity) * 100 : 0;

  return {
    breached: equity < thresholdEquity,
    usedPercent: Math.max(0, usedPercent),
    limitPercent: dailyLossPercent,
    thresholdEquity,
  };
}

export type DrawdownMode = 'static' | 'trailing';

/**
 * Total loss is an absolute drawdown whose allowed dollar size is always
 * totalLossPercent of the INITIAL balance. What varies by mode is the
 * baseline the floor hangs from:
 *
 * - 'static' (default, and the exact historical behavior): the floor is
 *   fixed at initialBalance - allowedLoss from day one, independent of any
 *   equity high-water mark. Published as such on the challenges page.
 * - 'trailing': the floor hangs the same allowed dollar loss below the
 *   account's highest recorded equity, so it ratchets UP as the trader
 *   makes new highs and never moves back down. The high-water mark is the
 *   persisted account.highestEquity field - stored on every equity write,
 *   so a process restart can never reset it. Callers pass
 *   max(initialBalance, highestEquity) so a brand-new account starts from
 *   exactly the static floor.
 *
 * No current product uses 'trailing'; the mode exists so custom/admin rule
 * sets can offer it, and an account only ever gets it explicitly (absent
 * field = 'static', matching every rule-set snapshot that predates this).
 */
export function checkTotalLoss(
  equity: number,
  initialBalance: number,
  totalLossPercent: number,
  mode: DrawdownMode = 'static',
  highestEquity?: number,
): DrawdownCheckResult {
  const allowedLoss = initialBalance * (totalLossPercent / 100);
  const baseline = mode === 'trailing' ? Math.max(initialBalance, highestEquity ?? initialBalance) : initialBalance;
  const thresholdEquity = baseline - allowedLoss;
  const loss = baseline - equity;
  const usedPercent = allowedLoss > 0 ? (loss / allowedLoss) * totalLossPercent : 0;

  return {
    breached: equity < thresholdEquity,
    usedPercent: Math.max(0, usedPercent),
    limitPercent: totalLossPercent,
    thresholdEquity,
  };
}
