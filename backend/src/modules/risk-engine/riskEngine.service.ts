import { TradingAccount } from '../../models/TradingAccount';
import { RiskScore } from '../../models/RiskScore';
import { checkDailyLoss, checkTotalLoss } from '../rule-engine/drawdown.rules';
import { FraudEngineService } from '../fraud-engine/fraudEngine.service';
import { AuditService } from '../audit/audit.service';

const NEAR_BREACH_THRESHOLD_PERCENT = 80; // flag accounts that have used >= 80% of their allowed daily/total loss budget

export interface NearBreachAccount {
  accountId: string;
  accountNumber: string;
  userId: string;
  dailyLossUsedPercent: number;
  totalLossUsedPercent: number;
  worstMetric: 'daily' | 'total';
}

export const RiskEngineService = {
  async getReviewQueue(page = 1, limit = 20) {
    return FraudEngineService.getReviewQueue(page, limit);
  },

  /** Surfaces active accounts that have burned through most of their daily or total loss budget - the admin "at risk" watchlist. */
  async getAccountsNearBreach(): Promise<NearBreachAccount[]> {
    const accounts = await TradingAccount.find({ status: 'active' }).lean();
    const flagged: NearBreachAccount[] = [];

    for (const account of accounts) {
      const daily = checkDailyLoss(account.equity, account.dayStartEquity, account.ruleSet.dailyLossPercent);
      const total = checkTotalLoss(account.equity, account.initialBalance, account.ruleSet.totalLossPercent);

      const dailyUsageRatio = (daily.usedPercent / daily.limitPercent) * 100;
      const totalUsageRatio = (total.usedPercent / total.limitPercent) * 100;

      if (dailyUsageRatio >= NEAR_BREACH_THRESHOLD_PERCENT || totalUsageRatio >= NEAR_BREACH_THRESHOLD_PERCENT) {
        flagged.push({
          accountId: String(account._id),
          accountNumber: account.accountNumber,
          userId: String(account.userId),
          dailyLossUsedPercent: Number(dailyUsageRatio.toFixed(1)),
          totalLossUsedPercent: Number(totalUsageRatio.toFixed(1)),
          worstMetric: dailyUsageRatio >= totalUsageRatio ? 'daily' : 'total',
        });
      }
    }

    return flagged.sort((a, b) => Math.max(b.dailyLossUsedPercent, b.totalLossUsedPercent) - Math.max(a.dailyLossUsedPercent, a.totalLossUsedPercent));
  },

  async overrideRiskScore(userId: string, adminId: string, score: number, reason: string) {
    let level: 'low' | 'medium' | 'high' | 'critical' = 'low';
    if (score >= 80) level = 'critical';
    else if (score >= 50) level = 'high';
    else if (score >= 25) level = 'medium';

    const riskScore = await RiskScore.findOneAndUpdate(
      { userId },
      { score, level, inReviewQueue: level === 'high' || level === 'critical', lastEvaluatedAt: new Date() },
      { upsert: true, new: true },
    );

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'risk_engine.score_overridden',
      targetType: 'RiskScore',
      targetId: userId,
      metadata: { score, reason },
    });

    return riskScore;
  },
};
