"use client";

import { useFetch } from "@/hooks/useFetch";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Pager } from "@/components/ui/Pager";
import { Badge } from "@/components/ui/Badge";
import { ProgressBar } from "@/components/ui/ProgressBar";

interface NearBreachAccount {
  _id: string;
  accountId: string;
  accountNumber: string;
  userId: string;
  dailyLossUsedPercent: number;
  totalLossUsedPercent: number;
  worstMetric: "daily" | "total";
}

interface RiskQueueEntry {
  _id: string;
  userId: { fullName: string; email: string };
  score: number;
  level: string;
}

interface MarketDataStatus {
  activeProvider: string;
  configuredProvider: string;
  degraded: boolean;
  symbolsTracked: number;
  symbolsLive: number;
  symbols: {
    symbol: string;
    lastTickAgoMs: number;
    stale: boolean;
    ticksPerMin: number;
    gapP50Ms: number | null;
    gapP95Ms: number | null;
    gapP99Ms: number | null;
    repeatedPricePct: number | null;
  }[];
}

export default function RiskEnginePage() {
  const { data: nearBreach, error: nearBreachError, reload: reloadNearBreach } = useFetch<NearBreachAccount[]>("/risk-engine/near-breach");
  const { data: marketData, error: marketDataError } = useFetch<MarketDataStatus>("/market-data/status");
  const {
    items: queue,
    pagination: queuePagination,
    page: queuePage,
    setPage: setQueuePage,
    error: queueError,
    reload: reloadQueue,
  } = usePaginatedFetch<RiskQueueEntry>("/risk-engine/review-queue");

  // Staff sockets auto-join the admin room - refresh both panels live
  // instead of requiring a manual reload to see a new risk signal.
  useSocketEvent("admin:risk_alert", () => {
    reloadNearBreach();
    reloadQueue();
  });

  const nearBreachRows = (nearBreach ?? []).map((a) => ({ ...a, _id: a.accountId }));

  const nearBreachColumns: Column<typeof nearBreachRows[number]>[] = [
    { header: "Account", cell: (a) => a.accountNumber },
    { header: "Worst Metric", cell: (a) => <span className="capitalize">{a.worstMetric} loss</span> },
    {
      header: "Usage",
      cell: (a) => (
        <div className="w-40">
          <ProgressBar percent={Math.max(a.dailyLossUsedPercent, a.totalLossUsedPercent)} tone="danger" />
        </div>
      ),
    },
    { header: "Daily %", cell: (a) => `${a.dailyLossUsedPercent.toFixed(1)}%` },
    { header: "Total %", cell: (a) => `${a.totalLossUsedPercent.toFixed(1)}%` },
  ];

  const queueColumns: Column<RiskQueueEntry>[] = [
    { header: "Trader", cell: (r) => r.userId?.fullName ?? "—" },
    { header: "Email", cell: (r) => r.userId?.email ?? "—" },
    { header: "Score", cell: (r) => r.score },
    { header: "Level", cell: (r) => <Badge tone={r.level === "critical" ? "danger" : "warning"}>{r.level}</Badge> },
  ];

  const marketRows = (marketData?.symbols ?? []).map((s) => ({ ...s, _id: s.symbol }));

  const marketColumns: Column<(typeof marketRows)[number]>[] = [
    { header: "Symbol", cell: (s) => s.symbol },
    {
      header: "Feed",
      cell: (s) => (s.stale ? <Badge tone="danger">stale</Badge> : <Badge tone="success">live</Badge>),
    },
    { header: "Last Tick", cell: (s) => `${(s.lastTickAgoMs / 1000).toFixed(1)}s ago` },
    { header: "Ticks/min", cell: (s) => s.ticksPerMin },
    { header: "Gap p50", cell: (s) => (s.gapP50Ms !== null ? `${s.gapP50Ms}ms` : "—") },
    { header: "Gap p95", cell: (s) => (s.gapP95Ms !== null ? `${s.gapP95Ms}ms` : "—") },
    { header: "Gap p99", cell: (s) => (s.gapP99Ms !== null ? `${s.gapP99Ms}ms` : "—") },
    {
      header: "Repeated Price",
      // Ticks arriving with an unchanged price - a high number means the
      // upstream is re-sending its last price rather than streaming real
      // updates (a coarse feed), even though the symbol reads as "live".
      cell: (s) =>
        s.repeatedPricePct !== null ? (
          <span className={s.repeatedPricePct > 80 ? "font-semibold text-warning" : undefined}>{s.repeatedPricePct}%</span>
        ) : (
          "—"
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Risk Engine</h1>

      <Card>
        <CardHeader>
          <CardTitle>Accounts Near Breach</CardTitle>
        </CardHeader>
        {nearBreachError ? (
          <p className="rounded-[var(--radius)] border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load near-breach accounts ({nearBreachError}). This does not mean nothing is near breach — reload before assuming it&apos;s clear.
          </p>
        ) : (
          <DataTable columns={nearBreachColumns} rows={nearBreachRows} emptyLabel="No accounts currently near a loss limit" />
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Market Data Health</CardTitle>
          {marketData && (
            <Badge tone={marketData.degraded ? "danger" : "success"}>
              {marketData.activeProvider}
              {marketData.degraded ? " (degraded)" : ""} · {marketData.symbolsLive}/{marketData.symbolsTracked} live
            </Badge>
          )}
        </CardHeader>
        {marketDataError ? (
          <p className="rounded-[var(--radius)] border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load market-data status ({marketDataError}).
          </p>
        ) : (
          <DataTable columns={marketColumns} rows={marketRows} emptyLabel="No live symbols right now" />
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Risk Review Queue</CardTitle>
        </CardHeader>
        {queueError ? (
          <p className="rounded-[var(--radius)] border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load the review queue ({queueError}). This does not mean the queue is empty — reload before assuming there&apos;s nothing to review.
          </p>
        ) : (
          <>
            <DataTable columns={queueColumns} rows={queue} emptyLabel="No traders in the review queue" />
            <Pager pagination={queuePagination} page={queuePage} onPageChange={setQueuePage} />
          </>
        )}
      </Card>
    </div>
  );
}
