"use client";

import { useAccounts } from "@/hooks/useAccounts";
import { useFetch } from "@/hooks/useFetch";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { StatTile } from "@/components/ui/StatTile";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge, statusTone } from "@/components/ui/Badge";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { EquityChart } from "@/components/dashboard/EquityChart";
import { EmptyAccountState } from "@/components/dashboard/EmptyAccountState";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";
import { RuleStatus, EquitySnapshotPoint } from "@/lib/ruleStatusTypes";

export default function OverviewPage() {
  const { accounts, selectedAccount, loading, error: accountsError } = useAccounts();

  const {
    data: ruleStatus,
    error: ruleStatusError,
    reload: reloadRuleStatus,
  } = useFetch<RuleStatus>(selectedAccount ? `/rule-engine/accounts/${selectedAccount._id}/status` : null, [selectedAccount?._id]);

  const { data: equityHistory } = useFetch<EquitySnapshotPoint[]>(
    selectedAccount ? `/trading/accounts/${selectedAccount._id}/equity-history` : null,
    [selectedAccount?._id],
  );

  useSocketEvent<{ accountId: string }>("account:equity_update", (payload) => {
    if (payload.accountId === selectedAccount?._id) reloadRuleStatus();
  });

  if (loading) return <PageLoadingSkeleton />;
  if (accountsError) {
    return (
      <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
        Couldn&apos;t load your accounts ({accountsError}).
      </div>
    );
  }
  if (accounts.length === 0 || !selectedAccount) return <EmptyAccountState />;

  const profit = selectedAccount.equity - selectedAccount.initialBalance;
  const profitPercent = (profit / selectedAccount.initialBalance) * 100;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Overview</h1>
          <p className="text-sm text-muted">Account {selectedAccount.accountNumber}</p>
        </div>
        <div className="flex gap-2">
          <Badge tone={statusTone(selectedAccount.status)}>{selectedAccount.status}</Badge>
          <Badge tone="accent">{selectedAccount.phase.replace("_", " ")}</Badge>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Balance" value={`$${selectedAccount.balance.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
        <StatTile label="Equity" value={`$${selectedAccount.equity.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
        <StatTile
          label="Profit / Loss"
          value={`${profit >= 0 ? "+" : ""}$${profit.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
          delta={`${profitPercent >= 0 ? "+" : ""}${profitPercent.toFixed(2)}%`}
          deltaTone={profit >= 0 ? "up" : "down"}
        />
        <StatTile label="Account Size" value={`$${selectedAccount.accountSize.toLocaleString()}`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Equity Curve</CardTitle>
        </CardHeader>
        <EquityChart data={equityHistory ?? []} />
      </Card>

      {ruleStatusError && (
        <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          Couldn&apos;t load rule status ({ruleStatusError}) - figures below may be out of date.
        </div>
      )}

      {ruleStatus && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Daily Loss Limit</CardTitle>
              <span className="text-sm text-muted">{ruleStatus.dailyLoss.usedPercent.toFixed(2)}% / {ruleStatus.dailyLoss.limitPercent}%</span>
            </CardHeader>
            <ProgressBar
              percent={(ruleStatus.dailyLoss.usedPercent / ruleStatus.dailyLoss.limitPercent) * 100}
              tone={ruleStatus.dailyLoss.usedPercent / ruleStatus.dailyLoss.limitPercent > 0.8 ? "danger" : "accent"}
            />
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Total Loss Limit</CardTitle>
              <span className="text-sm text-muted">{ruleStatus.totalLoss.usedPercent.toFixed(2)}% / {ruleStatus.totalLoss.limitPercent}%</span>
            </CardHeader>
            <ProgressBar
              percent={(ruleStatus.totalLoss.usedPercent / ruleStatus.totalLoss.limitPercent) * 100}
              tone={ruleStatus.totalLoss.usedPercent / ruleStatus.totalLoss.limitPercent > 0.8 ? "danger" : "accent"}
            />
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Profit Target</CardTitle>
              <span className="text-sm text-muted">
                {ruleStatus.profitTarget.currentProfitPercent.toFixed(2)}% / {ruleStatus.profitTarget.targetPercent}%
              </span>
            </CardHeader>
            <ProgressBar percent={(ruleStatus.profitTarget.currentProfitPercent / ruleStatus.profitTarget.targetPercent) * 100} />
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Minimum Trading Days</CardTitle>
              <span className="text-sm text-muted">
                {ruleStatus.tradingDays.completed} / {ruleStatus.tradingDays.required}
              </span>
            </CardHeader>
            <ProgressBar percent={(ruleStatus.tradingDays.completed / ruleStatus.tradingDays.required) * 100} />
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Consistency Rule</CardTitle>
              {/* limitPercent >= 100 is the backend's "no consistency rule" sentinel
                  (see ruleSets.ts's NO_CONSISTENCY_RULE) - mathematically no day's
                  share of profit can ever exceed 100%, so this account simply
                  doesn't have the rule rather than being at permanent risk of it. */}
              {ruleStatus.consistency.limitPercent < 100 && (
                <Badge tone={ruleStatus.consistency.violated ? "danger" : "success"}>
                  {ruleStatus.consistency.violated ? "Violated" : "OK"}
                </Badge>
              )}
            </CardHeader>
            <p className="text-sm text-muted">
              {ruleStatus.consistency.limitPercent < 100
                ? `Best day is ${ruleStatus.consistency.bestDayShare.toFixed(1)}% of total profit (limit ${ruleStatus.consistency.limitPercent}%)`
                : "This account has no consistency rule — no single day's profit is capped."}
            </p>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Payout Eligibility</CardTitle>
              <Badge tone={ruleStatus.payoutEligible ? "success" : "neutral"}>{ruleStatus.payoutEligible ? "Eligible" : "Not yet"}</Badge>
            </CardHeader>
            <p className="text-sm text-muted">
              {ruleStatus.payoutEligible
                ? "This account is funded and eligible to request payouts."
                : "Pass evaluation to unlock payout requests."}
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}
