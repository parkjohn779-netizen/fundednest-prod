"use client";

import { useState } from "react";
import { useFetch } from "@/hooks/useFetch";
import { Card } from "@/components/ui/Card";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";
import { Trophy } from "lucide-react";
import { cn } from "@/lib/cn";

interface LeaderboardEntry {
  accountNumber: string;
  traderName: string;
  accountSize: number;
  profitPercent?: number;
  returnPercent?: number;
  maxDrawdownPercent?: number;
  score?: number;
}

const TABS = [
  { mode: "highest_return", label: "Highest Return" },
  { mode: "risk_adjusted", label: "Risk-Adjusted" },
] as const;

export default function LeaderboardPage() {
  const [mode, setMode] = useState<(typeof TABS)[number]["mode"]>("highest_return");
  const { data, loading, error } = useFetch<LeaderboardEntry[]>(
    mode === "risk_adjusted" ? "/accounts/leaderboard?mode=risk_adjusted" : "/accounts/leaderboard",
    [mode],
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Leaderboard</h1>
        <p className="mt-1 text-sm text-muted-2">
          {mode === "risk_adjusted"
            ? "Ranked by return minus your worst drawdown - steady growth outranks a lucky, reckless run."
            : "Ranked by total return since funding."}
        </p>
      </div>

      <div role="tablist" aria-label="Leaderboard ranking mode" className="flex gap-2">
        {TABS.map((t) => (
          <button
            key={t.mode}
            role="tab"
            aria-selected={mode === t.mode}
            onClick={() => setMode(t.mode)}
            className={cn(
              "rounded-[var(--radius)] border px-4 py-2 text-sm font-medium transition-colors",
              mode === t.mode ? "border-accent-a bg-accent-a/10 text-accent-a" : "border-surface-border text-muted-2 hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <PageLoadingSkeleton withStats={false} />
      ) : error ? (
        <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          Couldn&apos;t load the leaderboard ({error}).
        </div>
      ) : (
        <Card>
          {(data ?? []).length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-2">No funded traders yet — be the first.</p>
          ) : (
            <div className="divide-y divide-surface-border">
              {(data ?? []).map((entry, i) => {
                const displayPercent = mode === "risk_adjusted" ? entry.score! : entry.profitPercent!;
                return (
                  <div key={entry.accountNumber} className="flex items-center justify-between py-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          "flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold",
                          i === 0 ? "bg-brand text-white" : "bg-surface-2 text-muted",
                        )}
                      >
                        {i < 3 ? <Trophy size={14} /> : i + 1}
                      </span>
                      <div>
                        <p className="text-sm font-medium text-foreground">{entry.traderName}</p>
                        <p className="text-xs text-muted-2">
                          {entry.accountNumber} · ${entry.accountSize.toLocaleString()}
                          {mode === "risk_adjusted" && entry.maxDrawdownPercent !== undefined && (
                            <> · return {entry.returnPercent!.toFixed(2)}% · worst drawdown {entry.maxDrawdownPercent.toFixed(2)}%</>
                          )}
                        </p>
                      </div>
                    </div>
                    <span className={displayPercent >= 0 ? "text-success font-semibold" : "text-danger font-semibold"}>
                      {displayPercent >= 0 ? "+" : ""}
                      {displayPercent.toFixed(2)}%
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
