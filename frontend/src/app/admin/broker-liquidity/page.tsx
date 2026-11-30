"use client";

import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { StatTile } from "@/components/ui/StatTile";
import { Badge } from "@/components/ui/Badge";
import { PriceAuthorityPanel } from "@/components/admin/PriceAuthorityPanel";

interface MarketDataStatus {
  activeProvider: string;
  configuredProvider: string;
  degraded: boolean;
  symbolsTracked: number;
  symbolsLive: number;
  symbols: { symbol: string; lastTickAgoMs: number; stale: boolean }[];
}

export default function BrokerLiquidityPage() {
  const { data, error } = useFetch<MarketDataStatus>("/market-data/status");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Broker / Liquidity</h1>

      {error && (
        <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          Couldn&apos;t load feed status ({error}).
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatTile
          label="Active Provider"
          value={
            <span className="capitalize">
              {data?.activeProvider ?? "—"}
              {data?.degraded && <span className="ml-2 text-xs font-normal uppercase text-warning">fallback</span>}
            </span>
          }
        />
        <StatTile label="Symbols Tracked" value={data?.symbolsTracked ?? 0} />
        <StatTile label="Symbols Live" value={data?.symbolsLive ?? 0} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Feed Health</CardTitle>
        </CardHeader>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(data?.symbols ?? []).map((s) => (
            <div key={s.symbol} className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-3">
              <p className="text-sm font-medium text-foreground">{s.symbol}</p>
              {/* Uses the backend's own `stale` flag rather than a flat
                  client-side cutoff - crypto pairs legitimately go tens of
                  seconds between real price changes (backend tolerates up
                  to 90s for them vs 15s for forex), so a uniform 5s
                  threshold here would flag healthy crypto feeds as stale. */}
              <Badge tone={s.stale ? "warning" : "success"} className="mt-1">
                {s.stale ? `${Math.round(s.lastTickAgoMs / 1000)}s stale` : "Live"}
              </Badge>
            </div>
          ))}
        </div>
      </Card>

      <PriceAuthorityPanel />
    </div>
  );
}
