"use client";

import { useAccounts } from "@/hooks/useAccounts";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge, statusTone } from "@/components/ui/Badge";
import { LinkButton } from "@/components/ui/Button";
import { EmptyAccountState } from "@/components/dashboard/EmptyAccountState";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";
import { useAccountStore } from "@/store/accountStore";

export default function ChallengesPage() {
  const { accounts, loading, error } = useAccounts();
  const setSelectedAccountId = useAccountStore((s) => s.setSelectedAccountId);

  if (loading) return <PageLoadingSkeleton withStats={false} />;
  if (error) {
    return (
      <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
        Couldn&apos;t load your accounts ({error}).
      </div>
    );
  }
  if (accounts.length === 0) return <EmptyAccountState />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-foreground">Challenges</h1>
        <LinkButton href="/pricing" variant="secondary">
          Buy Another Challenge
        </LinkButton>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        {accounts.map((acc) => {
          const profitPercent = ((acc.equity - acc.initialBalance) / acc.initialBalance) * 100;
          return (
            <Card key={acc._id}>
              <CardHeader>
                <CardTitle>{acc.accountNumber}</CardTitle>
                <Badge tone={statusTone(acc.status)}>{acc.status}</Badge>
              </CardHeader>
              <div className="space-y-2 text-sm">
                <Row label="Type" value={acc.accountKind.replace(/_/g, " ")} />
                <Row label="Size" value={`$${acc.accountSize.toLocaleString()}`} />
                <Row label="Phase" value={acc.phase.replace("_", " ")} />
                <Row label="Equity" value={`$${acc.equity.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
                <Row label="P/L" value={`${profitPercent >= 0 ? "+" : ""}${profitPercent.toFixed(2)}%`} />
                <Row label="Trading Days" value={`${acc.tradingDaysCount} / ${acc.ruleSet.minTradingDays}`} />
              </div>
              <LinkButton
                href="/dashboard/terminal"
                className="mt-5 w-full"
                variant="secondary"
                onClick={() => setSelectedAccountId(acc._id)}
              >
                Open Terminal
              </LinkButton>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted">{label}</span>
      <span className="font-medium text-foreground capitalize">{value}</span>
    </div>
  );
}
