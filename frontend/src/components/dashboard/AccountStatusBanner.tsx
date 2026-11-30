import { TradingAccount } from "@/lib/types";
import { isAccountBlocked, accountBlockReason } from "@/lib/accountStatus";

export function AccountStatusBanner({ account }: { account: TradingAccount | null }) {
  if (!account || !isAccountBlocked(account.status)) return null;

  const reason = accountBlockReason(account);
  const isPassed = account.status === "passed";

  return (
    <div
      className={
        isPassed
          ? "mb-6 rounded-[var(--radius)] border border-success/30 bg-success/5 px-4 py-3 text-sm text-foreground"
          : "mb-6 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
      }
    >
      <p className="font-semibold capitalize">{isPassed ? "Evaluation passed 🎉" : `Account ${account.status}`}</p>
      <p className="mt-1">{reason ?? "Trading and payouts are disabled on this account."}</p>
      {!isPassed && (
        <p className="mt-1 text-xs">
          Only an admin can restore this account.{" "}
          <a className="underline" href="mailto:support@fundednest.in">
            Contact Support
          </a>
          .
        </p>
      )}
    </div>
  );
}
