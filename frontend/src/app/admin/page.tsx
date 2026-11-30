"use client";

import { useFetch } from "@/hooks/useFetch";
import { StatTile } from "@/components/ui/StatTile";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";

interface OverviewStats {
  activeTraders: number;
  activeAccounts: number;
  passedAccounts: number;
  breachedAccounts: number;
  fundedAccounts: number;
  suspendedAccounts: number;
  totalAccounts: number;
}

interface RevenueStats {
  totalRevenue: number;
  totalPaidToTraders: number;
  firmProfit: number;
}

interface RiskEntry {
  accountId: string;
}

export default function AdminOverviewPage() {
  const { data: stats, error: statsError } = useFetch<OverviewStats>("/accounts/admin/overview");
  const { data: revenue, error: revenueError } = useFetch<RevenueStats>("/payments/admin/revenue");
  const { data: riskQueue, error: riskError } = useFetch<RiskEntry[]>("/risk-engine/near-breach");
  const { data: fraudQueue, error: fraudError } = useFetch<{ pagination: { total: number } }>("/fraud-engine/review-queue");

  const anyError = statsError || revenueError || riskError || fraudError;

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold text-foreground">Admin Overview</h1>

      {anyError && (
        <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          Some figures below failed to load and show as &ldquo;—&rdquo; rather than a real number - reload before trusting a blank tile as &ldquo;zero&rdquo;.
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Total Revenue" value={revenue ? `$${revenue.totalRevenue.toLocaleString()}` : "—"} />
        <StatTile label="Active Traders" value={stats ? stats.activeTraders : "—"} />
        <StatTile label="Firm Profit" value={revenue ? `$${revenue.firmProfit.toLocaleString()}` : "—"} />
        <StatTile label="Paid To Traders" value={revenue ? `$${revenue.totalPaidToTraders.toLocaleString()}` : "—"} />
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Passed Accounts" value={stats ? stats.passedAccounts : "—"} />
        <StatTile label="Funded Accounts" value={stats ? stats.fundedAccounts : "—"} />
        <StatTile label="Breached Accounts" value={stats ? stats.breachedAccounts : "—"} deltaTone="down" />
        <StatTile label="Suspended Accounts" value={stats ? stats.suspendedAccounts : "—"} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Risk Alerts</CardTitle>
          </CardHeader>
          <p className="text-3xl font-bold text-warning">{riskQueue ? riskQueue.length : "—"}</p>
          <p className="text-sm text-muted-2">Accounts within 80% of a loss limit</p>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Fraud Alerts</CardTitle>
          </CardHeader>
          <p className="text-3xl font-bold text-danger">{fraudQueue ? fraudQueue.pagination.total : "—"}</p>
          <p className="text-sm text-muted-2">Users in the fraud review queue</p>
        </Card>
      </div>
    </div>
  );
}
