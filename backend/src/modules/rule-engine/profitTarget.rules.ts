export interface ProfitTargetResult {
  reached: boolean;
  currentProfitPercent: number;
  targetPercent: number;
}

export function checkProfitTarget(equity: number, phaseStartBalance: number, targetPercent: number): ProfitTargetResult {
  const profit = equity - phaseStartBalance;
  const currentProfitPercent = phaseStartBalance > 0 ? (profit / phaseStartBalance) * 100 : 0;

  return {
    reached: currentProfitPercent >= targetPercent,
    currentProfitPercent,
    targetPercent,
  };
}

/**
 * Challenge type -> phase profit targets, per the FundedNest rule book:
 * One Step: 10% single target. Two Step: 8% (phase 1) then 5% (phase 2).
 * Instant Funding has no challenge phase (funded immediately, stricter ongoing rules).
 */
export const DEFAULT_TARGETS = {
  one_step: { phase1: 10 },
  two_step: { phase1: 8, phase2: 5 },
  instant_funding: {},
} as const;
