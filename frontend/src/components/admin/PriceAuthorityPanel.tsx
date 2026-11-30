"use client";

import { useEffect, useRef } from "react";
import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";

interface ProviderHealth {
  provider: string;
  state: string;
  epoch: number;
  connected: boolean;
  lastTickAgeMs: number | null;
  ticksReceived: number;
  ticksRejected: number;
  symbolsCovered: number;
  symbolsExpected: number;
  errorCount: number;
  healthScore: number;
  activeAsLegOf: string | null;
  servesAssetClasses: string[];
}

interface SymbolRow {
  symbol: string;
  marketStatus: "OPEN" | "CLOSED" | "UNKNOWN";
  marketOpen: boolean;
  brokerSymbol: string | null;
  legacy: { bid: number; ask: number; mid: number; ageMs: number } | null;
  authority: {
    bid: number;
    ask: number;
    mid: number;
    ageMs: number;
    quoteStatus: string;
    provider: string;
    epoch: number;
    executionEligible: boolean;
    executionBlockReason: string | null;
  } | null;
  spreadSource: "provider" | "synthetic";
  observedSpread: number | null;
  ticksPerMin: number;
  gapP50Ms: number | null;
  gapP95Ms: number | null;
  repeatedPricePct: number | null;
  agrees: boolean;
  outcome: string;
  divergenceReason: string | null;
  executionBlocked: boolean;
}

interface PriceAuthorityTelemetry {
  mode: "off" | "shadow" | "on";
  authoritativeProvider: string;
  composition: { fx: string; crypto: string } | null;
  authorityGoverns: boolean;
  legacyActiveProvider: string;
  authorityActiveProvider: string | null;
  authorityEpoch: number;
  degraded: boolean;
  fallbackOrder: string[];
  providers: ProviderHealth[];
  authorityStats: { accepted: number; rejected: number; rejectionsByReason: Record<string, number> };
  shadow: {
    comparisons: number;
    exactMatches: number;
    explainedDifferences: number;
    unexplainedDifferences: number;
    byOutcome: Record<string, number>;
    unexplained: { symbol: string; reason: string; at: number }[];
    unexplainedSymbols: string[];
    startedAt: number;
  };
  symbols: SymbolRow[];
  symbolsDisagreeing: string[];
  symbolsUnexplained: string[];
  closedMarketDisplayGap: string[];
  marketOpenSymbols: number;
  executableSymbols: number;
  syntheticSpreadSymbols: number;
}

const STATE_TONE: Record<string, "success" | "warning" | "danger" | "neutral" | "accent"> = {
  HEALTHY: "success",
  SECONDARY_ACTIVE: "accent",
  RECOVERING: "warning",
  DEGRADED: "warning",
  STALE: "warning",
  FAILOVER_PENDING: "danger",
  OFFLINE: "danger",
};

const QUOTE_TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  LIVE: "success",
  DELAYED: "warning",
  LAST_KNOWN: "neutral",
  STALE: "danger",
  OFFLINE: "danger",
};

function age(ms: number | null) {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  return `${(ms / 3_600_000).toFixed(1)}h`;
}

export function PriceAuthorityPanel() {
  const { data, error, reload } = useFetch<PriceAuthorityTelemetry>("/market-data/price-authority");

  // Polls rather than streams: this is an operator diagnostic watched only
  // during a migration, so a periodic refresh is cheaper than adding another
  // socket channel. reload is referenced through a ref so changing its
  // identity on each render doesn't tear down and recreate the interval.
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);
  useEffect(() => {
    const id = setInterval(() => void reloadRef.current(), 10_000);
    return () => clearInterval(id);
  }, []);

  if (error) {
    return (
      <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
        Couldn&apos;t load price-authority telemetry ({error}).
      </div>
    );
  }
  if (!data) return null;

  const clean = data.shadow.unexplainedDifferences === 0;

  return (
    <div className="space-y-6">
      {/* The two lines an operator must be able to trust at a glance, rendered
          verbatim from the backend so there is no second place where "who is
          authoritative" could be computed differently. */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-[var(--radius)] border border-accent-a/30 bg-accent-a/5 px-4 py-4">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted">
            Authoritative Execution Provider
          </p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-foreground">{data.authoritativeProvider}</p>
          {/* "HYBRID" alone cannot answer "is Twelve Data authoritative?".
              Spelling out which real feed serves which asset class can. */}
          {data.composition && (
            <p className="mt-1 text-sm font-medium uppercase tracking-wide text-accent-a">
              {data.composition.fx} (forex &amp; metals) · {data.composition.crypto} (crypto)
            </p>
          )}
          <p className="mt-2 text-sm text-muted">
            {data.authorityGoverns
              ? "PriceAuthority is serving every consumer."
              : "This is the feed customer orders actually price against right now."}
          </p>
        </div>
        <div
          className={`rounded-[var(--radius)] border px-4 py-4 ${
            data.mode === "on" ? "border-success/30 bg-success/5" : "border-surface-border bg-surface-2"
          }`}
        >
          <p className="text-xs font-semibold uppercase tracking-widest text-muted">Price Authority Mode</p>
          <p className="mt-1 text-2xl font-bold uppercase tracking-tight text-foreground">{data.mode}</p>
          <p className="mt-2 text-sm text-muted">
            {data.mode === "shadow"
              ? "Observing only. The legacy path still serves every consumer; disagreements are classified below."
              : data.mode === "off"
                ? "Inert. The legacy feed path is untouched."
                : "The authority is live for all consumers."}
          </p>
        </div>
      </div>

      {/* The spread customers actually fill against. Twelve Data publishes a
          single last price, so bid/ask are manufactured from a per-symbol
          constant that never widens - at news, at rollover, or in thin
          liquidity. That is a trading-economics fact, not a display detail,
          so it gets banner treatment rather than a column nobody scrolls to. */}
      {data.syntheticSpreadSymbols > 0 && (
        <div className="rounded-[var(--radius)] border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-warning">
          <span className="font-semibold">Spreads are synthetic on {data.syntheticSpreadSymbols} symbol(s).</span> The
          feed publishes a single last price, so bid and ask are derived from a fixed per-symbol constant. Customers
          fill against a spread that never widens on news or thin liquidity. Fixing this needs a provider that
          publishes real bid/ask — no Twelve Data plan tier does.
        </div>
      )}

      {/* A connected standby is NOT an executing provider. Spelling that out
          is the difference between an operator reading this panel correctly
          and assuming a switch has already happened. */}
      {data.providers.some((p) => p.connected && p.provider !== data.legacyActiveProvider && !p.activeAsLegOf) && (
        <div className="rounded-[var(--radius)] border border-surface-border bg-surface-2 px-4 py-3 text-sm text-muted">
          <span className="font-medium text-foreground">Standby providers are observational.</span>{" "}
          {data.providers
            .filter((p) => p.connected && p.provider !== data.legacyActiveProvider && !p.activeAsLegOf)
            .map((p) => p.provider)
            .join(", ")}{" "}
          {data.providers.filter((p) => p.connected && p.provider !== data.legacyActiveProvider && !p.activeAsLegOf).length === 1
            ? "is connected but has no execution authority"
            : "are connected but have no execution authority"}
          . Orders price against <span className="font-medium text-foreground">{data.authoritativeProvider}</span> only.
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        {[
          { label: "Epoch", value: data.authorityEpoch },
          { label: "Comparisons", value: data.shadow.comparisons.toLocaleString() },
          { label: "Exact matches", value: data.shadow.exactMatches.toLocaleString() },
          { label: "Explained", value: data.shadow.explainedDifferences.toLocaleString() },
        ].map((t) => (
          <div key={t.label} className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-3">
            <p className="text-xs uppercase text-muted">{t.label}</p>
            <p className="mt-1 text-lg font-semibold text-foreground">{t.value}</p>
          </div>
        ))}
        <div
          className={`rounded-[var(--radius)] border p-3 ${clean ? "border-success/30 bg-success/5" : "border-danger/30 bg-danger/5"}`}
        >
          <p className="text-xs uppercase text-muted">Unexplained</p>
          <p className={`mt-1 text-lg font-semibold ${clean ? "text-success" : "text-danger"}`}>
            {data.shadow.unexplainedDifferences.toLocaleString()}
          </p>
        </div>
      </div>

      {data.shadow.unexplained.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Unexplained divergences</CardTitle>
          </CardHeader>
          <p className="mb-3 text-sm text-danger">
            These block advancing the mode to <code>on</code>. Each must be understood, not dismissed.
          </p>
          <ul className="space-y-2">
            {data.shadow.unexplained.slice(-10).map((u, i) => (
              <li key={`${u.symbol}-${u.at}-${i}`} className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3 py-2">
                <p className="text-sm font-medium text-foreground">{u.symbol}</p>
                <p className="text-xs text-muted">{u.reason}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Providers</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-surface-border text-left text-xs uppercase text-muted">
                <th className="py-2 pr-4">Provider</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 pr-4">Connection</th>
                <th className="py-2 pr-4">State</th>
                <th className="py-2 pr-4">Epoch</th>
                <th className="py-2 pr-4">Score</th>
                <th className="py-2 pr-4">Last tick</th>
                <th className="py-2 pr-4">Coverage</th>
                <th className="py-2 pr-4">Ticks</th>
                <th className="py-2">Rejected</th>
              </tr>
            </thead>
            <tbody>
              {data.providers.map((p) => {
                const serving = p.provider === data.legacyActiveProvider;
                const asLeg = Boolean(p.activeAsLegOf);
                return (
                  <tr key={p.provider} className="border-b border-surface-border/50">
                    <td className="py-2 pr-4 font-medium text-foreground">{p.provider}</td>
                    <td className="py-2 pr-4">
                      <Badge tone={serving || asLeg ? "accent" : "neutral"}>
                        {serving ? "authoritative" : asLeg ? "serving (leg)" : "observational"}
                      </Badge>
                      {asLeg && (
                        <p className="mt-1 text-[11px] text-muted">
                          inside {p.activeAsLegOf} — {p.servesAssetClasses.join(", ")}
                        </p>
                      )}
                    </td>
                    <td className="py-2 pr-4">
                      <Badge tone={p.connected || asLeg ? "success" : "neutral"}>
                        {p.connected ? "connected" : asLeg ? "connected via leg" : "disconnected"}
                      </Badge>
                    </td>
                    <td className="py-2 pr-4">
                      <Badge tone={asLeg && !p.connected ? "success" : (STATE_TONE[p.state] ?? "neutral")}>
                        {asLeg && !p.connected ? "serving" : p.state.replace(/_/g, " ").toLowerCase()}
                      </Badge>
                    </td>
                    <td className="py-2 pr-4 text-muted">{p.epoch}</td>
                    <td className="py-2 pr-4 text-foreground">{p.healthScore}</td>
                    <td className="py-2 pr-4 text-muted">{age(p.lastTickAgeMs)}</td>
                    <td className="py-2 pr-4 text-muted">
                      {p.symbolsCovered}/{p.symbolsExpected || "—"}
                    </td>
                    <td className="py-2 pr-4 text-muted">{p.ticksReceived.toLocaleString()}</td>
                    <td className="py-2 text-muted">{p.ticksRejected.toLocaleString()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted">
          Failover order: {data.fallbackOrder.join(" → ")}. Providers not in this chain have no credentials configured
          and are not connected at all.
        </p>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            Symbols — {data.marketOpenSymbols}/{data.symbols.length} sessions open, {data.executableSymbols} executable
          </CardTitle>
        </CardHeader>
        {data.closedMarketDisplayGap.length > 0 && (
          <div className="mb-3 rounded-[var(--radius)] border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning">
            {data.closedMarketDisplayGap.length} closed-market symbol(s) show a display-only gap: legacy holds a
            last-known price the authority does not. Neither path allows execution.
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead>
              <tr className="border-b border-surface-border text-left text-xs uppercase text-muted">
                <th className="py-2 pr-3">Symbol</th>
                <th className="py-2 pr-3">Broker symbol</th>
                <th className="py-2 pr-3">Market</th>
                <th className="py-2 pr-3">Quote</th>
                <th className="py-2 pr-3">Spread</th>
                <th className="py-2 pr-3">Exec</th>
                <th className="py-2 pr-3">Legacy bid/ask</th>
                <th className="py-2 pr-3">Authority bid/ask</th>
                <th className="py-2 pr-3">Age</th>
                <th className="py-2 pr-3">Ticks/min</th>
                <th className="py-2 pr-3">Gap p50/p95</th>
                <th className="py-2 pr-3">Repeat %</th>
                <th className="py-2">Comparison</th>
              </tr>
            </thead>
            <tbody>
              {data.symbols.map((s) => (
                <tr key={s.symbol} className="border-b border-surface-border/50">
                  <td className="py-2 pr-3 font-medium text-foreground">{s.symbol}</td>
                  <td className="py-2 pr-3 font-mono text-xs text-muted">{s.brokerSymbol ?? "—"}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={s.marketStatus === "OPEN" ? "success" : "neutral"}>
                      {s.marketStatus.toLowerCase()}
                    </Badge>
                  </td>
                  <td className="py-2 pr-3">
                    <Badge tone={QUOTE_TONE[s.authority?.quoteStatus ?? ""] ?? "neutral"}>
                      {(s.authority?.quoteStatus ?? "no tick").replace(/_/g, " ").toLowerCase()}
                    </Badge>
                  </td>
                  <td className="py-2 pr-3">
                    <Badge tone={s.spreadSource === "provider" ? "success" : "warning"}>{s.spreadSource}</Badge>
                    {s.observedSpread !== null && (
                      <p className="mt-1 text-[11px] tabular-nums text-muted">{s.observedSpread}</p>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    {s.authority?.executionEligible ? (
                      <Badge tone="success">yes</Badge>
                    ) : (
                      <Badge tone={s.marketStatus === "OPEN" ? "danger" : "neutral"}>
                        {(s.authority?.executionBlockReason ?? "NO_TICK").replace(/_/g, " ").toLowerCase()}
                      </Badge>
                    )}
                  </td>
                  <td className="py-2 pr-3 tabular-nums text-muted">
                    {s.legacy ? `${s.legacy.bid} / ${s.legacy.ask}` : "—"}
                  </td>
                  <td className="py-2 pr-3 tabular-nums text-muted">
                    {s.authority ? `${s.authority.bid} / ${s.authority.ask}` : "—"}
                  </td>
                  <td className="py-2 pr-3 text-muted">{age(s.authority?.ageMs ?? null)}</td>
                  <td className="py-2 pr-3 text-muted">{s.ticksPerMin || "—"}</td>
                  <td className="py-2 pr-3 text-muted">
                    {s.gapP50Ms === null ? "—" : `${age(s.gapP50Ms)} / ${age(s.gapP95Ms)}`}
                  </td>
                  <td className="py-2 pr-3 text-muted">
                    {s.repeatedPricePct === null ? "—" : `${s.repeatedPricePct}%`}
                  </td>
                  <td className="py-2">
                    <Badge
                      tone={
                        s.outcome === "MATCH"
                          ? "success"
                          : s.outcome === "UNEXPLAINED_DIVERGENCE"
                            ? "danger"
                            : "warning"
                      }
                      className="normal-case"
                    >
                      {s.outcome.replace(/_/g, " ").toLowerCase()}
                    </Badge>
                    {s.divergenceReason && <p className="mt-1 text-[11px] text-muted">{s.divergenceReason}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ingest integrity</CardTitle>
        </CardHeader>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-3">
            <p className="text-xs uppercase text-muted">Accepted</p>
            <p className="mt-1 text-lg font-semibold text-foreground">{data.authorityStats.accepted.toLocaleString()}</p>
          </div>
          <div className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-3">
            <p className="text-xs uppercase text-muted">Rejected</p>
            <p className="mt-1 text-lg font-semibold text-foreground">{data.authorityStats.rejected.toLocaleString()}</p>
          </div>
          {Object.entries(data.authorityStats.rejectionsByReason).map(([reason, count]) => (
            <div key={reason} className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-3">
              <p className="text-xs uppercase text-muted">{reason.replace(/_/g, " ").toLowerCase()}</p>
              <p className="mt-1 text-lg font-semibold text-foreground">{count.toLocaleString()}</p>
            </div>
          ))}
        </div>
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Shadow outcomes</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {Object.entries(data.shadow.byOutcome)
              .filter(([, count]) => count > 0)
              .map(([outcome, count]) => (
                <Badge
                  key={outcome}
                  tone={outcome === "MATCH" ? "success" : outcome === "UNEXPLAINED_DIVERGENCE" ? "danger" : "warning"}
                  className="normal-case"
                >
                  {outcome.replace(/_/g, " ").toLowerCase()}: {count}
                </Badge>
              ))}
          </div>
        </div>
        <p className="mt-4 text-xs text-muted">
          Provider→server latency is reported as unavailable, not estimated — neither provider exposes a trustworthy
          origin timestamp, so any figure would be the gap between our clock and an unknown one.
        </p>
      </Card>
    </div>
  );
}
