/**
 * A scaling cycle is exactly one full calendar month starting from
 * `cycleStartAt` - not a rolling 30 days, so a trader always knows their
 * cycle boundary lines up with a real month (matches how competitors like
 * FTMO frame their scaling plans, and is far easier to explain/audit than a
 * rolling window).
 */
export function hasCompletedFullCalendarMonth(cycleStartAt: Date, now: Date): boolean {
  const cycleEnd = new Date(Date.UTC(cycleStartAt.getUTCFullYear(), cycleStartAt.getUTCMonth() + 1, cycleStartAt.getUTCDate()));
  return now.getTime() >= cycleEnd.getTime();
}

export interface ScalingEligibilityResult {
  eligible: boolean;
  growthPercent: number;
  requiredGrowthPercent: number;
  violationCount: number;
  atMaxLevel: boolean;
}

/**
 * A trader qualifies for a scale-up if the account grew by at least
 * `requiredGrowthPercent` over the cycle with zero rule violations (even
 * warnings - a consistency-rule warning still means the cycle wasn't clean)
 * and hasn't already hit the program's max scaling level.
 */
export function checkScalingEligibility(
  growthPercent: number,
  violationCount: number,
  currentScalingLevel: number,
  maxScalingLevel: number,
  requiredGrowthPercent = 10,
): ScalingEligibilityResult {
  const atMaxLevel = currentScalingLevel >= maxScalingLevel;
  return {
    eligible: !atMaxLevel && violationCount === 0 && growthPercent >= requiredGrowthPercent,
    growthPercent,
    requiredGrowthPercent,
    violationCount,
    atMaxLevel,
  };
}
