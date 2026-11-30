import { API_URL } from "@/lib/config";
export interface PricingPlan {
  id: string;
  challengeType: "one_step" | "two_step" | "instant_funding";
  name: string;
  priceUsd: number;
  profitTargetPhase1: number;
  profitTargetPhase2?: number;
  dailyLossPercent: number;
  totalLossPercent: number;
  minTradingDays: number;
  /** 100 means no consistency rule - see backend's ruleSets.ts NO_CONSISTENCY_RULE sentinel. */
  consistencyRulePercent: number;
  profitSplit: number;
}

export interface PricingGroup {
  accountSize: number;
  plans: PricingPlan[];
}

// Static fallback matching the FundedNest pricing table — used if the API is
// unreachable (e.g. static export/build time) so the pricing page never
// renders empty. FundedNest' own final pricing (set 2026-08-09), priced
// independently per challenge type, all three now going up to $200K - see
// backend/src/modules/pricing/pricingSeedData.ts, the actual source of
// truth this mirrors.
export const FALLBACK_PRICING: PricingGroup[] = [
  {
    accountSize: 5000,
    plans: [
      { id: "5k-2step", challengeType: "two_step", name: "$5K — 2 Step", priceUsd: 32, profitTargetPhase1: 8, profitTargetPhase2: 5, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "5k-1step", challengeType: "one_step", name: "$5K — 1 Step", priceUsd: 60, profitTargetPhase1: 10, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "5k-zero", challengeType: "instant_funding", name: "$5K — Zero (Instant Funding)", priceUsd: 60, profitTargetPhase1: 0, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 8, consistencyRulePercent: 10, profitSplit: 80 },
    ],
  },
  {
    accountSize: 10000,
    plans: [
      { id: "10k-2step", challengeType: "two_step", name: "$10K — 2 Step", priceUsd: 60, profitTargetPhase1: 8, profitTargetPhase2: 5, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "10k-1step", challengeType: "one_step", name: "$10K — 1 Step", priceUsd: 100, profitTargetPhase1: 10, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "10k-zero", challengeType: "instant_funding", name: "$10K — Zero (Instant Funding)", priceUsd: 90, profitTargetPhase1: 0, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 8, consistencyRulePercent: 10, profitSplit: 80 },
    ],
  },
  {
    accountSize: 25000,
    plans: [
      { id: "25k-2step", challengeType: "two_step", name: "$25K — 2 Step", priceUsd: 160, profitTargetPhase1: 8, profitTargetPhase2: 5, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "25k-1step", challengeType: "one_step", name: "$25K — 1 Step", priceUsd: 200, profitTargetPhase1: 10, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "25k-zero", challengeType: "instant_funding", name: "$25K — Zero (Instant Funding)", priceUsd: 180, profitTargetPhase1: 0, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 8, consistencyRulePercent: 10, profitSplit: 80 },
    ],
  },
  {
    accountSize: 50000,
    plans: [
      { id: "50k-2step", challengeType: "two_step", name: "$50K — 2 Step", priceUsd: 250, profitTargetPhase1: 8, profitTargetPhase2: 5, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "50k-1step", challengeType: "one_step", name: "$50K — 1 Step", priceUsd: 300, profitTargetPhase1: 10, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "50k-zero", challengeType: "instant_funding", name: "$50K — Zero (Instant Funding)", priceUsd: 250, profitTargetPhase1: 0, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 8, consistencyRulePercent: 10, profitSplit: 80 },
    ],
  },
  {
    accountSize: 100000,
    plans: [
      { id: "100k-2step", challengeType: "two_step", name: "$100K — 2 Step", priceUsd: 450, profitTargetPhase1: 8, profitTargetPhase2: 5, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "100k-1step", challengeType: "one_step", name: "$100K — 1 Step", priceUsd: 520, profitTargetPhase1: 10, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "100k-zero", challengeType: "instant_funding", name: "$100K — Zero (Instant Funding)", priceUsd: 450, profitTargetPhase1: 0, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 8, consistencyRulePercent: 10, profitSplit: 80 },
    ],
  },
  {
    accountSize: 200000,
    plans: [
      { id: "200k-2step", challengeType: "two_step", name: "$200K — 2 Step", priceUsd: 700, profitTargetPhase1: 8, profitTargetPhase2: 5, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "200k-1step", challengeType: "one_step", name: "$200K — 1 Step", priceUsd: 800, profitTargetPhase1: 10, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 5, consistencyRulePercent: 100, profitSplit: 80 },
      { id: "200k-zero", challengeType: "instant_funding", name: "$200K — Zero (Instant Funding)", priceUsd: 850, profitTargetPhase1: 0, dailyLossPercent: 3, totalLossPercent: 6, minTradingDays: 8, consistencyRulePercent: 10, profitSplit: 80 },
    ],
  },
];

export async function fetchPricingGroups(): Promise<PricingGroup[]> {
  try {
    const res = await fetch(`${API_URL}/pricing`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) throw new Error("Pricing fetch failed");
    const json = await res.json();
    return json.data as PricingGroup[];
  } catch {
    return FALLBACK_PRICING;
  }
}
