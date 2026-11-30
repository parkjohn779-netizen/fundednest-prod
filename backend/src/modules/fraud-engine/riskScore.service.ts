import { DetectedSignal } from './types';
import { RiskLevel } from '../../models/RiskScore';

export const SIGNAL_WEIGHTS: Record<string, number> = {
  vpn_proxy_tor: 15,
  multi_account_same_ip: 25,
  multi_account_same_device: 30,
  copy_trading: 20,
  identical_trade_pattern: 35,
  abnormal_frequency: 15,
  latency_abuse: 25,
  tick_manipulation: 25,
  impossible_travel: 20,
};

export interface RiskScoreResult {
  score: number;
  level: RiskLevel;
  factors: { type: string; weight: number }[];
}

/**
 * Combines independent fraud signals into a single 0-100 risk score.
 * Weights are additive but diminish for repeated signals of the same type
 * (a 3rd occurrence of the same signal shouldn't linearly stack forever),
 * then the total is capped at 100.
 */
export function computeRiskScore(signals: DetectedSignal[]): RiskScoreResult {
  const countByType = new Map<string, number>();
  let total = 0;
  const factors: { type: string; weight: number }[] = [];

  for (const signal of signals) {
    const occurrence = countByType.get(signal.type) ?? 0;
    const diminishingFactor = 1 / (occurrence + 1);
    const effectiveWeight = signal.weight * diminishingFactor;

    total += effectiveWeight;
    factors.push({ type: signal.type, weight: Number(effectiveWeight.toFixed(2)) });
    countByType.set(signal.type, occurrence + 1);
  }

  const score = Math.min(100, Math.round(total));

  let level: RiskLevel = 'low';
  if (score >= 80) level = 'critical';
  else if (score >= 50) level = 'high';
  else if (score >= 25) level = 'medium';

  return { score, level, factors };
}
