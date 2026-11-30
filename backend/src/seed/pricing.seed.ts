import { ChallengePlan } from '../models/ChallengePlan';
import { PRICING_TABLE } from '../modules/pricing/pricingSeedData';
import { buildRuleSet } from '../modules/challenges/ruleSets';
import { logger } from '../config/logger';

export async function seedPricing(): Promise<void> {
  let created = 0;
  let updated = 0;

  for (const row of PRICING_TABLE) {
    const ruleSet = buildRuleSet('standard', row.challengeType === 'instant_funding' ? 'instant_funding' : row.challengeType);

    const existing = await ChallengePlan.findOne({ accountSize: row.accountSize, challengeType: row.challengeType });
    if (existing) {
      // Keeps a redeploy in sync with pricingSeedData.ts/ruleSets.ts (a
      // currency/price change, or a risk-rule change like a tightened daily
      // loss %) instead of only ever seeding once and going stale. There is
      // no admin UI to hand-edit an individual plan's rule fields (only
      // create/toggle-active exist), so every ChallengePlan is always meant
      // to exactly mirror buildRuleSet('standard', ...) - safe to overwrite
      // unconditionally rather than risk silently clobbering an intentional
      // per-plan override that doesn't actually exist anywhere in the app.
      const changed =
        existing.priceUsd !== row.priceUsd ||
        existing.currency !== 'USD' ||
        existing.name !== row.name ||
        existing.dailyLossPercent !== ruleSet.dailyLossPercent ||
        existing.totalLossPercent !== ruleSet.totalLossPercent ||
        existing.minTradingDays !== ruleSet.minTradingDays ||
        existing.consistencyRulePercent !== ruleSet.consistencyRulePercent ||
        existing.maxLotSize !== ruleSet.maxLotSize;
      if (changed) {
        existing.priceUsd = row.priceUsd;
        existing.currency = 'USD';
        existing.name = row.name;
        existing.dailyLossPercent = ruleSet.dailyLossPercent;
        existing.totalLossPercent = ruleSet.totalLossPercent;
        existing.minTradingDays = ruleSet.minTradingDays;
        existing.consistencyRulePercent = ruleSet.consistencyRulePercent;
        existing.maxLotSize = ruleSet.maxLotSize;
        await existing.save();
        updated += 1;
      }
      continue;
    }

    await ChallengePlan.create({
      name: row.name,
      challengeType: row.challengeType,
      accountSize: row.accountSize,
      priceUsd: row.priceUsd,
      currency: 'USD',
      ruleSetKey: 'standard',
      profitTargetPhase1: ruleSet.profitTargetPhase1,
      profitTargetPhase2: ruleSet.profitTargetPhase2,
      dailyLossPercent: ruleSet.dailyLossPercent,
      totalLossPercent: ruleSet.totalLossPercent,
      minTradingDays: ruleSet.minTradingDays,
      consistencyRulePercent: ruleSet.consistencyRulePercent,
      leverage: 100,
      profitSplit: 80,
      maxPositions: ruleSet.maxPositions,
      maxLotSize: ruleSet.maxLotSize,
      scalingEnabled: true,
      isActive: true,
    });
    created += 1;
  }

  logger.info({ created, updated, total: PRICING_TABLE.length }, 'Pricing/challenge plans seeded');
}
