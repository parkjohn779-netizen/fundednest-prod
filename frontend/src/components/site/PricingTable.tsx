"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, ChevronDown, Gauge, Percent, ShieldAlert, Target, TrendingDown, Timer } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { PricingGroup } from "@/lib/pricingData";
import { useAuthStore } from "@/store/authStore";
import { api } from "@/lib/api";
import { count, usd } from "@/lib/format";

const TABS = [
  { key: "two_step", label: "Two Step" },
  { key: "one_step", label: "One Step" },
  { key: "instant_funding", label: "Instant (Zero)" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

const DISPLAY_CURRENCIES = [
  { code: "USD", symbol: "$" },
  { code: "EUR", symbol: "€" },
  { code: "GBP", symbol: "£" },
  { code: "CHF", symbol: "Fr" },
  { code: "INR", symbol: "₹" },
] as const;

interface FxRates {
  base: "USD";
  date: string;
  rates: Record<string, number>;
}

function isTab(value: string | undefined): value is TabKey {
  return TABS.some((t) => t.key === value);
}

export function PricingTable({ groups, initialType }: { groups: PricingGroup[]; initialType?: string }) {
  const [tab, setTab] = useState<TabKey>(isTab(initialType) ? initialType : "two_step");
  const sizes = useMemo(() => groups.filter((g) => g.plans.some((p) => p.challengeType === tab)).map((g) => g.accountSize), [groups, tab]);
  const [size, setSize] = useState<number>(() => (groups.some((g) => g.accountSize === 100000) ? 100000 : groups[0]?.accountSize ?? 0));
  const [checkingOut, setCheckingOut] = useState(false);
  const [displayCurrency, setDisplayCurrency] = useState<(typeof DISPLAY_CURRENCIES)[number]["code"]>("USD");
  const [rates, setRates] = useState<Record<string, number> | null>(null);
  const accessToken = useAuthStore((s) => s.accessToken);
  const router = useRouter();

  // Only the account-size label converts: fees are always billed in USD, and
  // the actual charge is converted only on the payment page itself.
  const loadRates = useCallback(() => {
    return api
      .get<FxRates>("/pricing/fx-rates", { auth: false })
      .then((data) => setRates(data.rates))
      .catch(() => setRates(null));
  }, []);

  useEffect(() => {
    loadRates();
  }, [loadRates]);

  const activeSize = sizes.includes(size) ? size : sizes[0];
  const plan = groups.find((g) => g.accountSize === activeSize)?.plans.find((p) => p.challengeType === tab);
  const symbol = DISPLAY_CURRENCIES.find((c) => c.code === displayCurrency)!.symbol;

  function sizeLabel(amount: number, compact = false): string {
    if (displayCurrency !== "USD" && rates) return `${symbol}${count(Math.round(amount * rates[displayCurrency]))}`;
    return compact ? `$${amount / 1000}K` : usd(amount);
  }

  function getStarted() {
    if (!plan) return;
    if (!accessToken) {
      router.push(`/register?plan=${plan.id}`);
      return;
    }
    setCheckingOut(true);
    router.push(`/checkout/${plan.id}`);
  }

  const rows = plan
    ? [
        { icon: Target, label: tab === "two_step" ? "Profit target, phase 1" : "Profit target", value: plan.profitTargetPhase1 > 0 ? `${plan.profitTargetPhase1}%` : "None" },
        ...(plan.profitTargetPhase2 ? [{ icon: Target, label: "Profit target, phase 2", value: `${plan.profitTargetPhase2}%` }] : []),
        { icon: ShieldAlert, label: "Maximum daily loss", value: `${plan.dailyLossPercent}%` },
        { icon: TrendingDown, label: "Maximum overall loss", value: `${plan.totalLossPercent}%` },
        { icon: CalendarDays, label: "Minimum trading days", value: `${plan.minTradingDays} days` },
        { icon: Gauge, label: "Consistency rule", value: plan.consistencyRulePercent >= 100 ? "None while you pass" : `${plan.consistencyRulePercent}%` },
        { icon: Percent, label: "Profit split", value: `${plan.profitSplit}%, up to 90%` },
        { icon: Timer, label: "Time limit", value: "None" },
      ]
    : [];

  return (
    <div className="panel p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Challenge type" className="inline-flex rounded-full border border-white/[0.08] bg-black/30 p-1">
          {TABS.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "rounded-full px-4 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
                tab === t.key ? "bg-brand text-white" : "text-muted hover:text-white",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative">
          <select
            value={displayCurrency}
            onChange={(e) => setDisplayCurrency(e.target.value as (typeof DISPLAY_CURRENCIES)[number]["code"])}
            aria-label="Currency for account sizes"
            className="appearance-none rounded-full border border-white/[0.08] bg-black/30 py-1.5 pl-3.5 pr-8 text-sm font-medium text-white outline-none focus:border-accent-b"
          >
            {DISPLAY_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code} className="bg-[#111827]">
                {c.code}
              </option>
            ))}
          </select>
          <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-2" />
        </div>
      </div>

      <div role="radiogroup" aria-label="Account size" className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-6">
        {sizes.map((s) => (
          <button
            key={s}
            role="radio"
            aria-checked={s === activeSize}
            onClick={() => setSize(s)}
            className={cn(
              "tabular rounded-[var(--radius)] border px-3 py-2.5 text-sm font-semibold transition-all",
              s === activeSize
                ? "border-accent-b bg-[#083344] text-white"
                : "border-white/[0.08] bg-black/20 text-muted hover:border-white/20 hover:text-white",
            )}
          >
            {sizeLabel(s, true)}
          </button>
        ))}
      </div>
      {displayCurrency !== "USD" && (
        <p className="mt-2 text-[11px] text-muted-2">
          {rates ? "Account sizes in your currency at today's rate. Fees are always billed in USD." : "Live rates unavailable, showing USD."}
        </p>
      )}

      {plan && (
        <div className="mt-6 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
          <dl className="well divide-y divide-white/[0.05]">
            {rows.map((r) => (
              <div key={r.label} className="flex items-center justify-between gap-4 px-4 py-3">
                <dt className="flex items-center gap-2.5 text-sm text-muted">
                  <r.icon size={15} className="text-accent-b" aria-hidden="true" />
                  {r.label}
                </dt>
                <dd className="tabular text-sm font-semibold text-white">{r.value}</dd>
              </div>
            ))}
          </dl>

          <div className="panel-accent flex flex-col justify-between p-6">
            <div>
              <p className="text-xs uppercase tracking-[0.1em] text-muted-2">{sizeLabel(activeSize)} account · total fee</p>
              <p className="tabular mt-2 font-display text-5xl font-extrabold tracking-tight text-white">{usd(plan.priceUsd)}</p>
              <p className="mt-2 text-xs text-muted">One-time and non-refundable. No subscription.</p>
            </div>
            <Button size="lg" className="mt-8 w-full" onClick={getStarted} disabled={checkingOut}>
              {checkingOut ? "Redirecting…" : "Start Challenge"} {!checkingOut && <ArrowRight size={18} />}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
