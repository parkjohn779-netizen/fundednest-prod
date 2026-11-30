"use client";

import { useFetch } from "@/hooks/useFetch";
import { StatTile } from "@/components/ui/StatTile";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

interface AnalyticsStats {
  passRate: number;
  breachRate: number;
  avgProfitPercent: number;
  byAccountKind: Record<string, number>;
  totalEvaluated: number;
}

const COLORS = ["#6366f1", "#22d3ee", "#fbbf24", "#f87171", "#a78bfa"];

export default function AdminAnalyticsPage() {
  const { data, error } = useFetch<AnalyticsStats>("/accounts/admin/analytics");

  const pieData = Object.entries(data?.byAccountKind ?? {}).map(([name, value]) => ({ name, value }));

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Analytics</h1>

      {error && (
        <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          Couldn&apos;t load analytics ({error}). The figures below are not real - reload before trusting them.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <StatTile label="Pass Rate" value={`${(data?.passRate ?? 0).toFixed(1)}%`} />
        <StatTile label="Breach Rate" value={`${(data?.breachRate ?? 0).toFixed(1)}%`} />
        <StatTile label="Avg Profit" value={`${(data?.avgProfitPercent ?? 0).toFixed(2)}%`} />
        <StatTile label="Total Evaluated" value={data?.totalEvaluated ?? 0} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Accounts By Type</CardTitle>
        </CardHeader>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label>
                {pieData.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={{ background: "#111827", border: "1px solid #334155", borderRadius: 8, color: "#f1f5f9", fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
