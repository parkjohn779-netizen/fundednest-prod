import { DailyProfit } from './types';

export interface ConsistencyCheckResult {
  violated: boolean;
  bestDay?: DailyProfit;
  bestDayShare: number;
  limitPercent: number;
  /** True while too few profitable days exist for the limit to be satisfiable. */
  notYetAssessable?: boolean;
  /** Profitable days required before the rule can be met at all. */
  daysNeededForCompliance?: number;
}

/**
 * No single trading day may contribute more than `limitPercent` of the total
 * profit counted toward the profit target. Only days with positive profit
 * count toward the denominator (losing days don't dilute the check).
 */
export function checkConsistencyRule(dailyProfits: DailyProfit[], limitPercent: number): ConsistencyCheckResult {
  const profitableDays = dailyProfits.filter((d) => d.profit > 0);
  const totalProfit = profitableDays.reduce((sum, d) => sum + d.profit, 0);

  if (totalProfit <= 0 || profitableDays.length === 0) {
    return { violated: false, bestDayShare: 0, limitPercent };
  }

  // The rule cannot be evaluated until compliance is arithmetically possible.
  //
  // With one profitable day the best day IS the total, so its share is 100%
  // and any limit below 100 is violated no matter how well the trader traded.
  // With two days the floor is 50%, with three 33%, and so on: to come in at
  // or under `limitPercent` a trader needs at least ceil(100 / limitPercent)
  // profitable days to spread the profit across.
  //
  // Below that threshold a "violation" says nothing about consistency - it
  // only says the trader has not traded enough days yet. Traders hit exactly
  // this and reported a consistency error on their very first trade; on a
  // 10% rule it fired unavoidably for the first nine profitable days, and at
  // the phase-pass check it silently withheld progression from someone who
  // had already reached the profit target.
  const daysNeededForCompliance = Math.ceil(100 / limitPercent);
  if (profitableDays.length < daysNeededForCompliance) {
    return { violated: false, bestDayShare: 0, limitPercent, notYetAssessable: true, daysNeededForCompliance };
  }

  const bestDay = profitableDays.reduce((max, d) => (d.profit > max.profit ? d : max));
  const bestDayShare = (bestDay.profit / totalProfit) * 100;

  return {
    violated: bestDayShare > limitPercent,
    bestDay,
    bestDayShare,
    limitPercent,
  };
}
