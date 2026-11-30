import { IRuleSet, RuleSetKey, AccountKind } from '../../models/TradingAccount';

type RuleSetTemplate = Omit<IRuleSet, 'profitTargetPhase1' | 'profitTargetPhase2'>;

// A single day's profit can never exceed the sum of every profitable day
// (checkConsistencyRule's own denominator), so a 100% cap can mathematically
// never trigger - this is the sentinel used to represent "no consistency
// rule" without needing a schema change (consistencyRulePercent is
// `required: true` on TradingAccount's ruleSetSchema).
const NO_CONSISTENCY_RULE = 100;

// Tightened again from the 4/8/4/30 baseline (itself already tightened once
// from an original 5/10/3/40) - lower loss ceilings and a longer minimum
// trading-day count raise the breach/repeat-purchase rate on the standard
// tier (the plan the large majority of purchases fall into). The
// consistency rule is dropped entirely for evaluation accounts (one_step/
// two_step, forced via buildRuleSet below) in exchange for the tighter loss
// limits - one fewer rule to manage, but materially harder to clear
// overall. Every number here must stay in sync with
// frontend/src/lib/pricingData.ts (the marketing page's static copy of
// these same figures) and this is the only place that needs editing to
// change what pricing.seed.ts writes into new ChallengePlan documents - see
// that file's buildRuleSet() call.
const STANDARD_BASE: RuleSetTemplate = {
  dailyLossPercent: 3,
  totalLossPercent: 6,
  minTradingDays: 5,
  consistencyRulePercent: NO_CONSISTENCY_RULE,
  newsTradingAllowed: false,
  newsBufferMinutes: 5,
  weekendHoldingAllowed: false,
  maxPositions: 10,
  maxLotSize: 4,
  lotSizeConsistency: true,
  // 2026-08 production data: 61% of all closed positions were held under
  // two minutes and those holds produced 76% of gross trader profit -
  // instant slippage-free simulated fills make ultra-short scalping
  // structurally advantaged versus any real venue, so short holds are
  // restricted as a published rule on every tier going forward. Applies to
  // NEW accounts only (the field is absent from older accounts' snapshots,
  // and assertMinimumHoldingSatisfied treats absence as exempt). Enforced
  // centrally in positionExitPolicy.ts; SL/TP/liquidation exits are exempt.
  minimumHoldingSeconds: 120,
  // Same 2026-08 audit: every one of the largest single-trade PnLs was
  // XAUUSD at 2-3 lots - gold's per-lot dollar swing dwarfs every FX pair
  // in the symbol set, so it gets its own aggregate cap (per-order AND
  // summed across simultaneous positions; see placeOrderCore). Inherited
  // by every tier via the spreads below; instant/live's maxLotSize is
  // already 2 so it only bites on evaluation tiers. New accounts only,
  // same snapshot semantics as minimumHoldingSeconds. Published on the
  // challenges page - keep the copy in sync when changing this.
  symbolMaxLots: { XAUUSD: 2 },
  // Same-symbol opposite-direction positions cancel each other's risk
  // while parking exposure both ways - in a simulated venue with no
  // financing friction this lets a trader lock a range and cherry-pick
  // whichever leg the market gifts them, so it's prohibited on every new
  // tier as a published rule (enforced in placeOrderCore, error code
  // HEDGING_NOT_ALLOWED). Legacy accounts: absent = allowed, same
  // snapshot semantics as every rule added since 2026-08.
  hedgingAllowed: false,
  // Payout rules, from November 2026. New accounts only, like every rule
  // above: published terms are never tightened after purchase.
  payoutMinAmount: 50,
  payoutIntervalDays: 14,
  payoutConsistencyPercent: 10,
};

// A paid-upgrade tier - deliberately stays looser than STANDARD (that's the
// product being sold), just tightened by the same proportion as the rest of
// this pass.
const AGGRESSIVE_BASE: RuleSetTemplate = {
  ...STANDARD_BASE,
  dailyLossPercent: 5,
  totalLossPercent: 9,
  maxLotSize: 6,
};

const VIP_BASE: RuleSetTemplate = {
  ...STANDARD_BASE,
  minTradingDays: 4,
  maxLotSize: 8,
  newsTradingAllowed: true,
};

// Instant Funding and Live both skip (or already sit past) the evaluation
// phase, so real capital is exposed to the firm from day one rather than
// just a simulated evaluation balance - rules are enforced far more
// strictly here than on any evaluation tier. Unlike the evaluation tiers,
// this DOES keep a real, enforced consistency rule (see
// ruleEngine.service.ts's evaluateAccount - funded instant_funding/live
// accounts run the consistency check against their current scaling cycle,
// disqualifying that month's scale-up on a violation).
const INSTANT_LIVE_BASE: RuleSetTemplate = {
  ...STANDARD_BASE,
  minTradingDays: 8,
  consistencyRulePercent: 10,
  maxLotSize: 2,
};

const BASE_BY_KEY: Record<RuleSetKey, RuleSetTemplate> = {
  standard: STANDARD_BASE,
  aggressive: AGGRESSIVE_BASE,
  vip: VIP_BASE,
  custom: STANDARD_BASE,
};

const EVALUATION_KINDS: AccountKind[] = ['one_step', 'two_step'];

export function buildRuleSet(
  ruleSetKey: RuleSetKey,
  accountKind: AccountKind,
  overrides: Partial<IRuleSet> = {},
): IRuleSet {
  const base = accountKind === 'instant_funding' || accountKind === 'live' ? INSTANT_LIVE_BASE : BASE_BY_KEY[ruleSetKey];

  const targets =
    accountKind === 'one_step'
      ? { profitTargetPhase1: 10 }
      : accountKind === 'two_step'
        ? { profitTargetPhase1: 8, profitTargetPhase2: 5 }
        : { profitTargetPhase1: 0 };

  const ruleSet: IRuleSet = { ...base, ...targets, ...overrides };

  // Removing the consistency rule for evaluation accounts is a firm-wide
  // policy decision, not a per-plan customization - enforced unconditionally
  // here so it can't be reintroduced by a stale ChallengePlan override.
  if (EVALUATION_KINDS.includes(accountKind)) {
    ruleSet.consistencyRulePercent = NO_CONSISTENCY_RULE;
  }

  return ruleSet;
}
