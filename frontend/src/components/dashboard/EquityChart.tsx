"use client";

import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

interface EquitySnapshotPoint {
  createdAt: string;
  equity: number;
  balance: number;
}

export function EquityChart({ data }: { data: EquitySnapshotPoint[] }) {
  if (data.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-muted-2">
        No equity history yet — place your first trade to start tracking.
      </div>
    );
  }

  const chartData = data.map((d) => ({
    time: new Date(d.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    equity: Number(d.equity.toFixed(2)),
  }));

  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
          <XAxis dataKey="time" tick={{ fill: "#8391a7", fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis
            tick={{ fill: "#8391a7", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            domain={["dataMin - 200", "dataMax + 200"]}
            width={70}
          />
          <Tooltip
            contentStyle={{ background: "#111827", border: "1px solid #334155", borderRadius: 8, color: "#f1f5f9", fontSize: 12 }}
            labelStyle={{ color: "#a3afc2" }}
          />
          <Area type="monotone" dataKey="equity" stroke="#818cf8" strokeWidth={2} fill="#6366f1" fillOpacity={0.12} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
