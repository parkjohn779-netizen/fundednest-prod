export interface PayoutEligibilityResult {
  eligible: boolean;
  availableProfit: number;
  reason?: string;
}

/** Profit up to this percentage of account size stays in the account as a reserve and is never payable out. */
export const PAYOUT_RESERVE_PERCENT = 5;

export function computeAvailableProfit(
  balance: number,
  initialBalance: number,
  totalPaidOut: number,
  reservePercent = PAYOUT_RESERVE_PERCENT,
): number {
  const profit = balance - initialBalance;
  const reserve = initialBalance * (reservePercent / 100);
  return Math.max(0, profit - reserve - totalPaidOut);
}

export function checkPayoutEligibility(
  accountStatus: string,
  accountPhase: string,
  payoutEligibleFlag: boolean,
  requestedAmount: number,
  availableProfit: number,
): PayoutEligibilityResult {
  if (!payoutEligibleFlag || accountPhase !== 'funded' || accountStatus !== 'active') {
    return { eligible: false, availableProfit, reason: 'Account is not a funded, payout-eligible account' };
  }

  if (requestedAmount <= 0) {
    return { eligible: false, availableProfit, reason: 'Requested amount must be positive' };
  }

  if (requestedAmount > availableProfit) {
    return { eligible: false, availableProfit, reason: `Requested amount exceeds available profit of ${availableProfit.toFixed(2)}` };
  }

  return { eligible: true, availableProfit };
}

export interface PayoutSplit {
  traderShare: number;
  firmShare: number;
}

export function computePayoutSplit(requestedAmount: number, profitSplitPercent: number): PayoutSplit {
  const traderShare = Number(((requestedAmount * profitSplitPercent) / 100).toFixed(2));
  const firmShare = Number((requestedAmount - traderShare).toFixed(2));
  return { traderShare, firmShare };
}
