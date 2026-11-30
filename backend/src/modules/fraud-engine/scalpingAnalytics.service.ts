import { Types } from 'mongoose';
import { Position } from '../../models/Position';
import { TradingAccount } from '../../models/TradingAccount';

export interface AccountScalpingProfile {
  tradingAccountId: string;
  accountNumber: string;
  accountKind: string;
  accountStatus: string;
  hasHoldingRule: boolean;
  closedPositions: number;
  under30s: number;
  under60s: number;
  under120s: number;
  pctUnder120s: number;
  manualUnder120s: number;
  medianHoldSeconds: number;
  profitUnder120s: number;
  profitTotal: number;
  /** Share of the account's gross positive profit earned on sub-2-minute holds, 0-100. */
  shortHoldProfitShare: number;
  /** 0-100 advisory score. 0-20 normal, 21-40 monitor, 41-60 warning, 61-80 high, 81-100 severe. Analytics only - published account rules, not this score, decide enforcement. */
  scalpingRiskScore: number;
}

/** Accounts with fewer closed trades than this are skipped - a 3-trade account hitting 100% short-hold ratio is noise, not signal. */
const MIN_CLOSED_POSITIONS = 10;

/**
 * Read-only scalping analytics per account, computed from server-recorded
 * openedAt/closedAt (never client-supplied durations). Advisory by design:
 * the enforceable rule is ruleSet.minimumHoldingSeconds via
 * positionExitPolicy; this score exists so admins can see behavior on
 * accounts whose purchased terms predate that rule (hasHoldingRule=false),
 * and spot residual abuse patterns (e.g. SL/TP placed so tight they act as
 * a synthetic sub-2-minute exit) on accounts that have it.
 *
 * In-memory aggregation is deliberate at the current scale (thousands of
 * closed positions platform-wide); revisit with a $group pipeline once
 * position counts make the projection itself expensive.
 */
export async function getScalpingAnalytics(): Promise<AccountScalpingProfile[]> {
  const closed = await Position.find({ status: 'closed', openedAt: { $exists: true }, closedAt: { $exists: true } })
    .select('tradingAccountId openedAt closedAt pnl closeReason')
    .lean();

  const byAccount = new Map<string, { durations: number[]; under30: number; under60: number; under120: number; manualUnder120: number; profitUnder120: number; profitTotal: number; grossPositive: number; grossPositiveUnder120: number }>();

  for (const p of closed) {
    const key = String(p.tradingAccountId);
    let acc = byAccount.get(key);
    if (!acc) {
      acc = { durations: [], under30: 0, under60: 0, under120: 0, manualUnder120: 0, profitUnder120: 0, profitTotal: 0, grossPositive: 0, grossPositiveUnder120: 0 };
      byAccount.set(key, acc);
    }
    const durMs = new Date(p.closedAt as Date).getTime() - new Date(p.openedAt as Date).getTime();
    const pnl = p.pnl ?? 0;
    acc.durations.push(durMs);
    acc.profitTotal += pnl;
    if (pnl > 0) acc.grossPositive += pnl;
    if (durMs < 30_000) acc.under30++;
    if (durMs < 60_000) acc.under60++;
    if (durMs < 120_000) {
      acc.under120++;
      acc.profitUnder120 += pnl;
      if (pnl > 0) acc.grossPositiveUnder120 += pnl;
      if (p.closeReason === 'manual') acc.manualUnder120++;
    }
  }

  const accountIds = [...byAccount.keys()].map((id) => new Types.ObjectId(id));
  const accounts = await TradingAccount.find({ _id: { $in: accountIds } })
    .select('accountNumber accountKind status ruleSet.minimumHoldingSeconds')
    .lean();
  const accountById = new Map(accounts.map((a) => [String(a._id), a]));

  const profiles: AccountScalpingProfile[] = [];
  for (const [id, m] of byAccount) {
    if (m.durations.length < MIN_CLOSED_POSITIONS) continue;
    const account = accountById.get(id);
    if (!account) continue;

    const sorted = [...m.durations].sort((a, b) => a - b);
    const medianMs = sorted[Math.floor(sorted.length / 2)];
    const pctUnder120 = (m.under120 / m.durations.length) * 100;
    const pctUnder30 = (m.under30 / m.durations.length) * 100;
    const shortHoldProfitShare = m.grossPositive > 0 ? (m.grossPositiveUnder120 / m.grossPositive) * 100 : 0;

    // Composite: how much of the trading is ultra-short (weight .5), how
    // much of the PROFIT comes from ultra-short holds (weight .3 - the
    // business-relevant part), and how extreme the short tail is (.2).
    const score = Math.min(100, Math.round(pctUnder120 * 0.5 + shortHoldProfitShare * 0.3 + pctUnder30 * 0.2));

    profiles.push({
      tradingAccountId: id,
      accountNumber: account.accountNumber,
      accountKind: account.accountKind,
      accountStatus: account.status,
      hasHoldingRule: (account.ruleSet?.minimumHoldingSeconds ?? 0) > 0,
      closedPositions: m.durations.length,
      under30s: m.under30,
      under60s: m.under60,
      under120s: m.under120,
      pctUnder120s: Math.round(pctUnder120 * 10) / 10,
      manualUnder120s: m.manualUnder120,
      medianHoldSeconds: Math.round(medianMs / 100) / 10,
      profitUnder120s: Math.round(m.profitUnder120 * 100) / 100,
      profitTotal: Math.round(m.profitTotal * 100) / 100,
      shortHoldProfitShare: Math.round(shortHoldProfitShare * 10) / 10,
      scalpingRiskScore: score,
    });
  }

  return profiles.sort((a, b) => b.scalpingRiskScore - a.scalpingRiskScore);
}
