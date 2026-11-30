import { ChallengePlan } from '../../models/ChallengePlan';

export const PricingService = {
  async listActivePlans() {
    return ChallengePlan.find({ isActive: true }).sort({ accountSize: 1, sortOrder: 1 });
  },

  async getPlanById(id: string) {
    return ChallengePlan.findById(id);
  },

  async groupedForWebsite() {
    const plans = await this.listActivePlans();
    const grouped = new Map<number, { accountSize: number; plans: Record<string, unknown>[] }>();

    for (const plan of plans) {
      if (!grouped.has(plan.accountSize)) {
        grouped.set(plan.accountSize, { accountSize: plan.accountSize, plans: [] });
      }
      grouped.get(plan.accountSize)!.plans.push({
        id: plan._id,
        challengeType: plan.challengeType,
        name: plan.name,
        priceUsd: plan.priceUsd,
        profitTargetPhase1: plan.profitTargetPhase1,
        profitTargetPhase2: plan.profitTargetPhase2,
        dailyLossPercent: plan.dailyLossPercent,
        totalLossPercent: plan.totalLossPercent,
        minTradingDays: plan.minTradingDays,
        consistencyRulePercent: plan.consistencyRulePercent,
        profitSplit: plan.profitSplit,
      });
    }

    return Array.from(grouped.values()).sort((a, b) => a.accountSize - b.accountSize);
  },
};
