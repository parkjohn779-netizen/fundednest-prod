import { AccountSize, ChallengeType } from '../../models/ChallengePlan';

export interface PricingRow {
  accountSize: AccountSize;
  challengeType: ChallengeType;
  name: string;
  priceUsd: number;
}

// Source of truth: FundedNest's own final pricing table (USD), set
// 2026-08-09 - supersedes the earlier pass that matched FundingPips'
// pricing dollar-for-dollar. This is FundedNest' own decision, priced
// independently per challenge type and, unlike before, all three types now
// go all the way up to $200K (previously only Zero did).
export const PRICING_TABLE: PricingRow[] = [
  { accountSize: 5000, challengeType: 'two_step', name: '$5K — 2 Step', priceUsd: 32 },
  { accountSize: 5000, challengeType: 'one_step', name: '$5K — 1 Step', priceUsd: 60 },
  { accountSize: 5000, challengeType: 'instant_funding', name: '$5K — Zero (Instant Funding)', priceUsd: 60 },

  { accountSize: 10000, challengeType: 'two_step', name: '$10K — 2 Step', priceUsd: 60 },
  { accountSize: 10000, challengeType: 'one_step', name: '$10K — 1 Step', priceUsd: 100 },
  { accountSize: 10000, challengeType: 'instant_funding', name: '$10K — Zero (Instant Funding)', priceUsd: 90 },

  { accountSize: 25000, challengeType: 'two_step', name: '$25K — 2 Step', priceUsd: 160 },
  { accountSize: 25000, challengeType: 'one_step', name: '$25K — 1 Step', priceUsd: 200 },
  { accountSize: 25000, challengeType: 'instant_funding', name: '$25K — Zero (Instant Funding)', priceUsd: 180 },

  { accountSize: 50000, challengeType: 'two_step', name: '$50K — 2 Step', priceUsd: 250 },
  { accountSize: 50000, challengeType: 'one_step', name: '$50K — 1 Step', priceUsd: 300 },
  { accountSize: 50000, challengeType: 'instant_funding', name: '$50K — Zero (Instant Funding)', priceUsd: 250 },

  { accountSize: 100000, challengeType: 'two_step', name: '$100K — 2 Step', priceUsd: 450 },
  { accountSize: 100000, challengeType: 'one_step', name: '$100K — 1 Step', priceUsd: 520 },
  { accountSize: 100000, challengeType: 'instant_funding', name: '$100K — Zero (Instant Funding)', priceUsd: 450 },

  { accountSize: 200000, challengeType: 'two_step', name: '$200K — 2 Step', priceUsd: 700 },
  { accountSize: 200000, challengeType: 'one_step', name: '$200K — 1 Step', priceUsd: 800 },
  { accountSize: 200000, challengeType: 'instant_funding', name: '$200K — Zero (Instant Funding)', priceUsd: 850 },
];
