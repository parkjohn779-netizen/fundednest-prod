import { Payment } from '../../models/Payment';
import { Payout } from '../../models/Payout';
import { TradingAccount } from '../../models/TradingAccount';
import { ChallengePlan } from '../../models/ChallengePlan';
import { PAYOUT_RESERVE_PERCENT } from '../payouts/payout.rules';

export interface ChallengeTypeCohort {
  challengeType: string;
  accounts: number;
  active: number;
  breached: number;
  funded: number;
  passRatePercent: number;
  breachRatePercent: number;
  revenue: number;
  payoutsPaid: number;
  netAfterPayouts: number;
}

export interface EconomicsSnapshot {
  revenue: {
    gross: number;
    refunded: number;
    net: number;
    byPurpose: Record<string, number>;
  };
  payoutLiability: {
    /** Trader share of payout requests currently requested/under_review/approved - money already asked for. */
    requestedOutstanding: number;
    /** Estimated trader share of every payout-eligible funded account's currently-available profit - money that could be requested today. */
    eligibleEstimated: number;
    total: number;
  };
  payoutsPaidAllTime: number;
  funnel: {
    totalAccounts: number;
    active: number;
    breached: number;
    funded: number;
    evaluationPassRatePercent: number;
    breachRatePercent: number;
  };
  netMarginAfterLiability: number;
  cohorts: ChallengeTypeCohort[];
}

/**
 * Point-in-time business economics from the same collections the trading
 * system itself writes - no separate bookkeeping to drift. Two deliberate
 * conservatisms: liability counts BOTH outstanding requests and an
 * estimate of what every eligible funded account could request right now
 * (worst-case exposure, per the audit's exposure-monitoring requirement),
 * and "net margin" subtracts that full liability, so the number shown is
 * the floor, not the expectation.
 */
export async function getEconomicsSnapshot(): Promise<EconomicsSnapshot> {
  const [payments, payouts, accounts, plans] = await Promise.all([
    Payment.find({ status: { $in: ['succeeded', 'partially_refunded', 'refunded'] } })
      .select('amount refundedAmount purpose challengePlanId')
      .lean(),
    Payout.find().select('traderShare status').lean(),
    TradingAccount.find()
      .select('challengeType accountKind status phase payoutEligible balance initialBalance profitSplit')
      .lean(),
    ChallengePlan.find().select('challengeType').lean(),
  ]);
  const planTypeById = new Map(plans.map((p) => [String(p._id), p.challengeType]));

  const byPurpose: Record<string, number> = {};
  let gross = 0;
  let refunded = 0;
  for (const p of payments) {
    gross += p.amount;
    refunded += p.refundedAmount ?? 0;
    byPurpose[p.purpose] = (byPurpose[p.purpose] ?? 0) + p.amount - (p.refundedAmount ?? 0);
  }

  let requestedOutstanding = 0;
  let payoutsPaidAllTime = 0;
  for (const p of payouts) {
    if (p.status === 'paid') payoutsPaidAllTime += p.traderShare;
    else if (p.status === 'requested' || p.status === 'under_review' || p.status === 'approved') requestedOutstanding += p.traderShare;
  }

  let eligibleEstimated = 0;
  const cohortMap = new Map<string, { accounts: number; active: number; breached: number; funded: number }>();
  let totalAccounts = 0;
  let active = 0;
  let breached = 0;
  let funded = 0;

  for (const a of accounts) {
    totalAccounts++;
    if (a.status === 'active') active++;
    if (a.status === 'breached') breached++;
    const isFunded = a.phase === 'funded';
    if (isFunded) funded++;

    const key = a.challengeType ?? 'unknown';
    let c = cohortMap.get(key);
    if (!c) {
      c = { accounts: 0, active: 0, breached: 0, funded: 0 };
      cohortMap.set(key, c);
    }
    c.accounts++;
    if (a.status === 'active') c.active++;
    if (a.status === 'breached') c.breached++;
    if (isFunded) c.funded++;

    // Same formula the payout eligibility endpoint uses: profit above the
    // reserve floor, times the trader's split.
    if (isFunded && a.payoutEligible && a.status === 'active') {
      const reserve = a.initialBalance * (PAYOUT_RESERVE_PERCENT / 100);
      const available = a.balance - a.initialBalance - reserve;
      if (available > 0) eligibleEstimated += (available * (a.profitSplit ?? 80)) / 100;
    }
  }

  // Cohort revenue = CHALLENGE-PURCHASE net revenue attributed via the
  // purchased plan's challengeType (add-ons/resets stay in the byPurpose
  // totals above rather than being force-attributed to a cohort); paid
  // payouts attributed via the receiving account's type.
  const revenueByType: Record<string, number> = {};
  const paidByType: Record<string, number> = {};
  for (const p of payments) {
    if (!p.challengePlanId) continue;
    const type = planTypeById.get(String(p.challengePlanId));
    if (!type) continue;
    revenueByType[type] = (revenueByType[type] ?? 0) + p.amount - (p.refundedAmount ?? 0);
  }
  const accountsById = new Map(accounts.map((a) => [String(a._id), a]));
  const paidPayouts = await Payout.find({ status: 'paid' }).select('traderShare tradingAccountId').lean();
  for (const p of paidPayouts) {
    const acct = accountsById.get(String(p.tradingAccountId));
    const key = acct?.challengeType ?? 'unknown';
    paidByType[key] = (paidByType[key] ?? 0) + p.traderShare;
  }

  const netRevenue = gross - refunded;
  const cohorts: ChallengeTypeCohort[] = [...cohortMap.entries()].map(([challengeType, c]) => {
    const revenue = revenueByType[challengeType] ?? 0;
    const paid = paidByType[challengeType] ?? 0;
    return {
      challengeType,
      accounts: c.accounts,
      active: c.active,
      breached: c.breached,
      funded: c.funded,
      passRatePercent: c.accounts > 0 ? Math.round((c.funded / c.accounts) * 1000) / 10 : 0,
      breachRatePercent: c.accounts > 0 ? Math.round((c.breached / c.accounts) * 1000) / 10 : 0,
      revenue: Math.round(revenue * 100) / 100,
      payoutsPaid: Math.round(paid * 100) / 100,
      netAfterPayouts: Math.round((revenue - paid) * 100) / 100,
    };
  }).sort((a, b) => b.revenue - a.revenue);

  const liabilityTotal = requestedOutstanding + eligibleEstimated;

  return {
    revenue: {
      gross: Math.round(gross * 100) / 100,
      refunded: Math.round(refunded * 100) / 100,
      net: Math.round(netRevenue * 100) / 100,
      byPurpose: Object.fromEntries(Object.entries(byPurpose).map(([k, v]) => [k, Math.round(v * 100) / 100])),
    },
    payoutLiability: {
      requestedOutstanding: Math.round(requestedOutstanding * 100) / 100,
      eligibleEstimated: Math.round(eligibleEstimated * 100) / 100,
      total: Math.round(liabilityTotal * 100) / 100,
    },
    payoutsPaidAllTime: Math.round(payoutsPaidAllTime * 100) / 100,
    funnel: {
      totalAccounts,
      active,
      breached,
      funded,
      evaluationPassRatePercent: totalAccounts > 0 ? Math.round((funded / totalAccounts) * 1000) / 10 : 0,
      breachRatePercent: totalAccounts > 0 ? Math.round((breached / totalAccounts) * 1000) / 10 : 0,
    },
    netMarginAfterLiability: Math.round((netRevenue - payoutsPaidAllTime - liabilityTotal) * 100) / 100,
    cohorts,
  };
}
