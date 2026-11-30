"use client";

import { useFetch } from "@/hooks/useFetch";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Pager } from "@/components/ui/Pager";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";

interface RiskQueueEntry {
  _id: string;
  userId: { _id: string; fullName: string; email: string };
  score: number;
  level: string;
  factors: { type: string; weight: number }[];
}

interface ScalpingProfile {
  /** DataTable row key - aliased from tradingAccountId below. */
  _id: string;
  tradingAccountId: string;
  accountNumber: string;
  accountKind: string;
  accountStatus: string;
  hasHoldingRule: boolean;
  closedPositions: number;
  pctUnder120s: number;
  manualUnder120s: number;
  medianHoldSeconds: number;
  profitUnder120s: number;
  profitTotal: number;
  shortHoldProfitShare: number;
  scalpingRiskScore: number;
}

function scoreTone(score: number): "danger" | "warning" | "neutral" {
  if (score > 60) return "danger";
  if (score > 40) return "warning";
  return "neutral";
}

export default function FraudDetectionPage() {
  const { items: entries, pagination, page, setPage, error, reload } = usePaginatedFetch<RiskQueueEntry>("/fraud-engine/review-queue");
  const { data: scalping, error: scalpingError } = useFetch<ScalpingProfile[]>("/fraud-engine/scalping-analytics");

  // Staff sockets auto-join the admin room - refresh the queue the moment a
  // new fraud signal fires instead of waiting for a manual page reload.
  useSocketEvent("admin:fraud_alert", () => reload());

  async function suspend(userId: string) {
    const result = await confirmAction({
      title: "Suspend this trader?",
      description: "Their account access will be revoked immediately.",
      confirmLabel: "Suspend User",
      tone: "danger",
      requireReason: true,
      reasonLabel: "Reason for suspension",
    });
    if (!result.confirmed || !result.reason) {
      if (result.confirmed) toast.warning("A reason is required to suspend a user");
      return;
    }

    try {
      await api.post(`/fraud-engine/users/${userId}/suspend`, { reason: result.reason });
      toast.success("User suspended");
      reload();
    } catch (err) {
      toast.error("Failed to suspend user", err instanceof ApiError ? err.message : undefined);
    }
  }

  const columns: Column<RiskQueueEntry>[] = [
    { header: "Trader", cell: (r) => r.userId?.fullName ?? "—" },
    { header: "Email", cell: (r) => r.userId?.email ?? "—" },
    { header: "Risk Score", cell: (r) => r.score },
    { header: "Level", cell: (r) => <Badge tone={r.level === "critical" ? "danger" : "warning"}>{r.level}</Badge> },
    {
      header: "Signals",
      // factors accumulates one row per fraud-sweep cycle a condition still
      // holds (by design - persistent signals should keep compounding the
      // risk score), so the same type can appear dozens of times. Deduping
      // by type for display only (not touching the score itself) is what
      // keeps this column from forcing the row wide enough to push the
      // Actions column off-screen.
      cell: (r) => {
        const counts = new Map<string, number>();
        for (const f of r.factors) counts.set(f.type, (counts.get(f.type) ?? 0) + 1);
        const label = Array.from(counts.entries())
          .map(([type, count]) => `${type.replace(/_/g, " ")}${count > 1 ? ` (×${count})` : ""}`)
          .join(", ");
        // The DataTable cell itself is whitespace-nowrap (correct for every
        // other column) - this child's own white-space wins over that
        // inherited value regardless of Tailwind class-ordering, which a
        // conflicting utility class on the <td> itself would not reliably do.
        return (
          <span className="block max-w-xs whitespace-normal" style={{ whiteSpace: "normal" }}>
            {label}
          </span>
        );
      },
    },
    {
      header: "Actions",
      cell: (r) => (
        <Button size="sm" variant="danger" onClick={() => suspend(r.userId._id)}>
          Suspend User
        </Button>
      ),
    },
  ];

  const scalpingColumns: Column<ScalpingProfile>[] = [
    { header: "Account", cell: (s) => s.accountNumber },
    { header: "Kind", cell: (s) => <span className="capitalize">{s.accountKind.replace(/_/g, " ")}</span> },
    { header: "Status", cell: (s) => <Badge tone={s.accountStatus === "active" ? "success" : "neutral"}>{s.accountStatus}</Badge> },
    {
      header: "Score",
      cell: (s) => <Badge tone={scoreTone(s.scalpingRiskScore)}>{s.scalpingRiskScore}</Badge>,
    },
    { header: "Closed", cell: (s) => s.closedPositions },
    { header: "<2min %", cell: (s) => `${s.pctUnder120s}%` },
    { header: "Median Hold", cell: (s) => `${s.medianHoldSeconds}s` },
    {
      header: "<2min Profit",
      cell: (s) => (
        <span className={s.profitUnder120s > 0 ? "text-success" : s.profitUnder120s < 0 ? "text-danger" : undefined}>
          ${s.profitUnder120s.toLocaleString()} ({s.shortHoldProfitShare}%)
        </span>
      ),
    },
    {
      header: "Holding Rule",
      cell: (s) => (s.hasHoldingRule ? <Badge tone="success">2-min rule</Badge> : <Badge tone="warning">legacy — none</Badge>),
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Fraud Detection</h1>
      <Card>
        <CardHeader>
          <CardTitle>Review Queue</CardTitle>
        </CardHeader>
        {error ? (
          <p className="rounded-[var(--radius)] border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load the review queue ({error}). This does not mean the queue is empty — reload before assuming there&apos;s nothing to review.
          </p>
        ) : (
          <>
            <DataTable columns={columns} rows={entries} emptyLabel="No fraud signals in review" />
            <Pager pagination={pagination} page={page} onPageChange={setPage} />
          </>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Scalping Analytics</CardTitle>
        </CardHeader>
        <p className="mb-4 text-sm text-muted">
          Advisory scores from server-recorded holding durations — 0–20 normal, 21–40 monitor, 41–60 warning, 61–80
          high risk, 81–100 severe. Accounts without the 2-minute holding rule (purchased before it existed) are the
          ones to watch: the rule itself now blocks sub-2-minute manual exits on newer accounts. Enforcement always
          follows published account rules, never this score alone.
        </p>
        {scalpingError ? (
          <p className="rounded-[var(--radius)] border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load scalping analytics ({scalpingError}).
          </p>
        ) : (
          <DataTable
            columns={scalpingColumns}
            rows={(scalping ?? []).map((s) => ({ ...s, _id: s.tradingAccountId }))}
            emptyLabel="No accounts with enough closed trades yet"
          />
        )}
      </Card>
    </div>
  );
}
