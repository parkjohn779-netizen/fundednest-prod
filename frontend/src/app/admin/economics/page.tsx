"use client";

import { useMemo, useState } from "react";
import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Input, Label } from "@/components/ui/Input";
import { sanitizeDecimal } from "@/lib/numericInput";

interface Cohort {
  challengeType: string;
  accounts: number;
  active: number;
  breached: number;
  funded: number;
  passRatePercent: number;
  breachRatePercent: number;
  revenue: number;
  payoutsPaid: number;
  netAfterPayouts: number;
}

interface EconomicsSnapshot {
  revenue: { gross: number; refunded: number; net: number; byPurpose: Record<string, number> };
  payoutLiability: { requestedOutstanding: number; eligibleEstimated: number; total: number };
  payoutsPaidAllTime: number;
  funnel: {
    totalAccounts: number;
    active: number;
    breached: number;
    funded: number;
    evaluationPassRatePercent: number;
    breachRatePercent: number;
  };
  netMarginAfterLiability: number;
  cohorts: Cohort[];
}

function money(n: number): string {
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

/**
 * Deterministic per-challenge economics plus a small Monte Carlo spread.
 * All client-side and fully transparent: expected cost per challenge =
 * passRate x payoutRate x avgPayout; profit = fee - costs. The Monte Carlo
 * draws Bernoulli pass/payout outcomes per challenge to show how lumpy
 * real cohorts of this size actually are - the p5/p95 band is the point,
 * not the mean (which matches the deterministic number by construction).
 */
function simulate(params: { fee: number; passRatePct: number; payoutRatePct: number; avgPayout: number; processingPct: number; cac: number; cohortSize: number }) {
  const { fee, passRatePct, payoutRatePct, avgPayout, processingPct, cac, cohortSize } = params;
  const passP = passRatePct / 100;
  const payoutP = payoutRatePct / 100;
  const perChallengeCosts = fee * (processingPct / 100) + cac;
  const expectedPayoutCost = passP * payoutP * avgPayout;
  const expectedProfit = fee - perChallengeCosts - expectedPayoutCost;
  const breakEvenCac = fee - fee * (processingPct / 100) - expectedPayoutCost;

  // 2000 cohorts is plenty for a stable p5/p95 at typical sizes and cheap
  // enough to run on every keystroke.
  const runs: number[] = [];
  for (let r = 0; r < 2000; r++) {
    let profit = 0;
    for (let i = 0; i < cohortSize; i++) {
      profit += fee - perChallengeCosts;
      if (Math.random() < passP && Math.random() < payoutP) profit -= avgPayout;
    }
    runs.push(profit);
  }
  runs.sort((a, b) => a - b);
  const p = (q: number) => runs[Math.min(runs.length - 1, Math.floor((q / 100) * runs.length))];

  return { expectedProfit, breakEvenCac, cohortP5: p(5), cohortP50: p(50), cohortP95: p(95) };
}

export default function EconomicsPage() {
  const { data, error } = useFetch<EconomicsSnapshot>("/analytics/economics");

  const [fee, setFee] = useState("60");
  const [passRate, setPassRate] = useState("8");
  const [payoutRate, setPayoutRate] = useState("60");
  const [avgPayout, setAvgPayout] = useState("400");
  const [processingPct, setProcessingPct] = useState("3");
  const [cac, setCac] = useState("10");
  const [cohortSize, setCohortSize] = useState("100");

  const sim = useMemo(() => {
    const params = {
      fee: Number(fee) || 0,
      passRatePct: Number(passRate) || 0,
      payoutRatePct: Number(payoutRate) || 0,
      avgPayout: Number(avgPayout) || 0,
      processingPct: Number(processingPct) || 0,
      cac: Number(cac) || 0,
      cohortSize: Math.min(2000, Math.max(1, Math.round(Number(cohortSize) || 1))),
    };
    return simulate(params);
  }, [fee, passRate, payoutRate, avgPayout, processingPct, cac, cohortSize]);

  const cohortColumns: Column<(Cohort & { _id: string })>[] = [
    { header: "Type", cell: (c) => <span className="capitalize">{c.challengeType.replace(/_/g, " ")}</span> },
    { header: "Accounts", cell: (c) => c.accounts },
    { header: "Active", cell: (c) => c.active },
    { header: "Breached", cell: (c) => `${c.breached} (${c.breachRatePercent}%)` },
    { header: "Funded", cell: (c) => `${c.funded} (${c.passRatePercent}%)` },
    { header: "Revenue", cell: (c) => money(c.revenue) },
    { header: "Payouts Paid", cell: (c) => money(c.payoutsPaid) },
    {
      header: "Net",
      cell: (c) => <span className={c.netAfterPayouts >= 0 ? "text-success" : "text-danger"}>{money(c.netAfterPayouts)}</span>,
    },
  ];

  const stats = data
    ? [
        { label: "Net Revenue", value: money(data.revenue.net), sub: `gross ${money(data.revenue.gross)} − refunds ${money(data.revenue.refunded)}` },
        { label: "Payouts Paid (all time)", value: money(data.payoutsPaidAllTime), sub: "trader share actually sent" },
        {
          label: "Payout Liability",
          value: money(data.payoutLiability.total),
          sub: `${money(data.payoutLiability.requestedOutstanding)} requested + ${money(data.payoutLiability.eligibleEstimated)} eligible now`,
        },
        {
          label: "Net Margin (worst case)",
          value: money(data.netMarginAfterLiability),
          sub: "net revenue − paid − full liability",
        },
        {
          label: "Pass / Breach Rate",
          value: `${data.funnel.evaluationPassRatePercent}% / ${data.funnel.breachRatePercent}%`,
          sub: `${data.funnel.funded} funded · ${data.funnel.breached} breached of ${data.funnel.totalAccounts}`,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Challenge Economics</h1>

      {error ? (
        <p className="rounded-[var(--radius)] border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
          Couldn&apos;t load economics ({error}). The figures below are not real — reload before trusting them.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {stats.map((s) => (
            <Card key={s.label}>
              <p className="text-xs uppercase text-muted-2">{s.label}</p>
              <p className="mt-1 text-xl font-bold text-foreground">{s.value}</p>
              <p className="mt-1 text-xs text-muted">{s.sub}</p>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Cohorts by Challenge Type</CardTitle>
        </CardHeader>
        <DataTable
          columns={cohortColumns}
          rows={(data?.cohorts ?? []).map((c) => ({ ...c, _id: c.challengeType }))}
          emptyLabel="No accounts yet"
        />
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Product Simulator</CardTitle>
        </CardHeader>
        <p className="mb-4 text-sm text-muted">
          Deterministic per-challenge economics plus a Monte Carlo band showing how lumpy a real cohort of this size
          is. Nothing here changes any live rule — it&apos;s a planning calculator.
        </p>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
          {(
            [
              ["Fee (USD)", fee, setFee],
              ["Pass rate %", passRate, setPassRate],
              ["Payout rate %", payoutRate, setPayoutRate],
              ["Avg payout (USD)", avgPayout, setAvgPayout],
              ["Processing %", processingPct, setProcessingPct],
              ["CAC (USD)", cac, setCac],
              ["Cohort size", cohortSize, setCohortSize],
            ] as const
          ).map(([label, value, setter]) => (
            <div key={label}>
              <Label htmlFor={label}>{label}</Label>
              <Input id={label} type="text" inputMode="decimal" value={value} onChange={(e) => setter(sanitizeDecimal(e.target.value))} />
            </div>
          ))}
        </div>
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-4">
            <p className="text-xs uppercase text-muted-2">Expected profit / challenge</p>
            <p className={`mt-1 text-lg font-bold ${sim.expectedProfit >= 0 ? "text-success" : "text-danger"}`}>
              ${sim.expectedProfit.toFixed(2)}
            </p>
          </div>
          <div className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-4">
            <p className="text-xs uppercase text-muted-2">Break-even CAC</p>
            <p className="mt-1 text-lg font-bold text-foreground">${sim.breakEvenCac.toFixed(2)}</p>
          </div>
          <div className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-4">
            <p className="text-xs uppercase text-muted-2">Cohort profit p50</p>
            <p className="mt-1 text-lg font-bold text-foreground">{money(sim.cohortP50)}</p>
          </div>
          <div className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-4">
            <p className="text-xs uppercase text-muted-2">Cohort p5 – p95</p>
            <p className={`mt-1 text-lg font-bold ${sim.cohortP5 < 0 ? "text-danger" : "text-foreground"}`}>
              {money(sim.cohortP5)} – {money(sim.cohortP95)}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
