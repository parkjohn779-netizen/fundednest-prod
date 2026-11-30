"use client";

import { useFetch } from "@/hooks/useFetch";
import { StatTile } from "@/components/ui/StatTile";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

interface RevenueStats {
  totalRevenue: number;
  totalPaidToTraders: number;
  firmProfit: number;
  dailySeries: { date: string; revenue: number; count: number }[];
}

export default function AdminRevenuePage() {
  const { data, error } = useFetch<RevenueStats>("/payments/admin/revenue");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Revenue</h1>

      {error && (
        <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          Couldn&apos;t load revenue figures ({error}). The numbers below are not real - reload before trusting them.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatTile label="Total Revenue" value={data ? `$${data.totalRevenue.toLocaleString()}` : "—"} />
        <StatTile label="Paid To Traders" value={data ? `$${data.totalPaidToTraders.toLocaleString()}` : "—"} />
        <StatTile label="Firm Profit" value={data ? `$${data.firmProfit.toLocaleString()}` : "—"} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Revenue — Last 30 Days</CardTitle>
        </CardHeader>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data?.dailySeries ?? []}>
              <XAxis dataKey="date" tick={{ fill: "#8391a7", fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: "#8391a7", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ background: "#111827", border: "1px solid #334155", borderRadius: 8, color: "#f1f5f9", fontSize: 12 }} />
              <Bar dataKey="revenue" fill="#6366f1" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
