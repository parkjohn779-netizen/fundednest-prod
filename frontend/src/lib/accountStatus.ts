import { TradingAccount } from "./types";

/** Statuses on which trading actions are unavailable. 'passed' is included - a passed account is locked read-only by design (its successor is the tradable one) - but it gets celebratory copy, not the admin-restore warning. */
export const BLOCKED_ACCOUNT_STATUSES = ["breached", "suspended", "frozen", "passed"] as const;

export function isAccountBlocked(status: TradingAccount["status"]): boolean {
  return (BLOCKED_ACCOUNT_STATUSES as readonly string[]).includes(status);
}

export function accountBlockReason(account: Pick<TradingAccount, "breachReason" | "adminNotes" | "status">): string | undefined {
  if (account.status === "passed") {
    return "Evaluation passed — this account is preserved read-only. Your next-stage account is in the account switcher, and its credentials were emailed to you.";
  }
  return account.breachReason || account.adminNotes || undefined;
}
