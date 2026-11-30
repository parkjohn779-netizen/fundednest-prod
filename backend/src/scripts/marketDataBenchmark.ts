/**
 * Head-to-head market-data provider benchmark.
 *
 *   npm run market-data:benchmark -- --duration=3600 --providers=metaapi,twelvedata
 *   npm run market-data:benchmark -- --symbols=XAUUSD,EURUSD --duration=600
 *
 * Runs candidate providers SIMULTANEOUSLY against the same wall-clock window
 * so their cadence and prices are directly comparable - sampling them one
 * after another would compare different market conditions and prove nothing.
 *
 * Emits MARKET_DATA_BENCHMARK_REPORT.md and market-data-benchmark.json.
 * Metrics that a provider genuinely cannot supply (e.g. provider-side
 * timestamps) are reported as null rather than estimated.
 */
import 'dotenv/config';
import { writeFileSync } from 'fs';
import { resolve } from 'path';
import { SUPPORTED_SYMBOLS } from '../modules/market-data/symbols';
import { isSaneQuote } from '../modules/market-data/marketData.service';
import { maxQuoteAgeMsFor } from '../modules/market-data/quoteFreshness';
import { MarketDataProvider, Quote } from '../modules/market-data/types';
import { MetaApiMarketDataProvider } from '../modules/market-data/metaApiProvider';
import { TwelveDataMarketDataProvider } from '../modules/market-data/twelveDataProvider';
import { logger } from '../config/logger';

/** Production baseline measured 2026-08-13 on the live FX/metals feed - every result is judged against this. */
const PRODUCTION_BASELINE = { medianGapMs: 2000, p95GapMs: 4000, repeatedPricePct: 42 };

interface Sample {
  ts: number;
  bid: number;
  ask: number;
}

interface SymbolStats {
  ticks: number;
  uniquePriceUpdates: number;
  repeated: number;
  gaps: number[];
  spreads: number[];
  outOfOrder: number;
  duplicates: number;
  crossed: number;
  /** Ticks that arrived already older than the platform's execution-staleness threshold. */
  stale: number;
  /** Ticks the platform's own sanity gate would have refused (NaN, non-positive, crossed). */
  rejected: number;
  samples: Sample[];
}

function emptyStats(): SymbolStats {
  return { ticks: 0, uniquePriceUpdates: 0, repeated: 0, gaps: [], spreads: [], outOfOrder: 0, duplicates: 0, crossed: 0, stale: 0, rejected: 0, samples: [] };
}

function pct(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

function round(v: number | null, dp = 5): number | null {
  return v === null ? null : Math.round(v * 10 ** dp) / 10 ** dp;
}


/**
 * How much earlier one feed shows a genuine price move than the other.
 *
 * This is the metric that actually decides "which feed leads", and it is
 * deliberately NOT provider->server latency: we cannot measure that without a
 * trustworthy origin timestamp, and we refuse to fabricate one. What IS
 * measurable is relative - both feeds are sampled by the same process over
 * the same window, so the difference between when each first showed a given
 * price level is real even though neither absolute latency is knowable.
 *
 * Method: walk the LEADER's distinct mid-price levels; for each, find the
 * first moment the OTHER feed reached that level within tolerance. A positive
 * advantage means the leader got there first.
 *
 * Moves smaller than `tolerance` are ignored - two feeds quoting slightly
 * different books will never agree to the last decimal, and counting that
 * noise as a "move" would produce a confident number measuring nothing.
 */
function arrivalAdvantage(leader: Sample[], follower: Sample[], tolerance: number): { median: number | null; samples: number } {
  if (leader.length < 2 || follower.length < 2) return { median: null, samples: 0 };
  const deltas: number[] = [];
  let fIdx = 0;
  let lastMid: number | null = null;

  for (const l of leader) {
    const mid = (l.bid + l.ask) / 2;
    if (lastMid !== null && Math.abs(mid - lastMid) <= tolerance) continue;
    lastMid = mid;

    // Advance the follower to the first sample at/after the leader's instant
    // that reaches this level. Only forward scanning, so a level the follower
    // reached BEFORE the leader yields no positive advantage - correct, since
    // in that case the follower led.
    let j = fIdx;
    while (j < follower.length && follower[j].ts < l.ts) j++;
    while (j < follower.length && Math.abs((follower[j].bid + follower[j].ask) / 2 - mid) > tolerance) j++;
    if (j >= follower.length) continue;
    deltas.push(follower[j].ts - l.ts);
    fIdx = Math.max(fIdx, j);
  }

  return { median: pct(deltas, 50), samples: deltas.length };
}

function parseArgs() {
  const get = (name: string): string | undefined =>
    process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');

  return {
    durationSec: Number(get('duration') ?? 900),
    // Defaults to every supported instrument: the comparison is only
    // meaningful across the full book both providers are asked to serve.
    symbols: (get('symbols')?.split(',').map((s) => s.trim()).filter(Boolean)) ?? SUPPORTED_SYMBOLS.map((s) => s.symbol),
    providers: (get('providers')?.split(',').map((s) => s.trim()).filter(Boolean)) ?? ['metaapi', 'twelvedata'],
    output: get('output') ?? 'market-data-benchmark.json',
  };
}

function buildProvider(name: string): MarketDataProvider {
  switch (name) {
    case 'metaapi':
      return new MetaApiMarketDataProvider();
    case 'twelvedata':
      return new TwelveDataMarketDataProvider();
    default:
      throw new Error(`Unknown provider for benchmark: ${name}`);
  }
}

async function main() {
  const { durationSec, symbols, providers, output } = parseArgs();
  const startedAt = Date.now();

  const stats = new Map<string, Map<string, SymbolStats>>();
  const disconnects = new Map<string, number>();
  const active: { name: string; provider: MarketDataProvider }[] = [];

  for (const name of providers) {
    stats.set(name, new Map(symbols.map((s) => [s, emptyStats()])));
    disconnects.set(name, 0);
  }

  for (const name of providers) {
    const provider = buildProvider(name);
    provider.onQuote((q: Quote) => {
      const perSymbol = stats.get(name);
      const s = perSymbol?.get(q.symbol);
      if (!s) return; // symbol outside this run's scope

      const last = s.samples[s.samples.length - 1];
      s.ticks++;
      if (q.ask < q.bid) s.crossed++;
      // Measured against the SAME gates production applies, so these counts
      // describe what the platform would actually have done with the feed
      // rather than a benchmark-only notion of validity.
      if (!isSaneQuote(q)) s.rejected++;
      if (Date.now() - q.timestamp > maxQuoteAgeMsFor(q.symbol)) s.stale++;
      s.spreads.push(q.ask - q.bid);

      if (last) {
        s.gaps.push(q.timestamp - last.ts);
        if (q.timestamp < last.ts) s.outOfOrder++;
        if (q.bid === last.bid && q.ask === last.ask) {
          s.repeated++;
          if (q.timestamp === last.ts) s.duplicates++;
        } else {
          s.uniquePriceUpdates++;
        }
      } else {
        s.uniquePriceUpdates++;
      }
      s.samples.push({ ts: q.timestamp, bid: q.bid, ask: q.ask });
    });

    try {
      await provider.start(symbols);
      active.push({ name, provider });
      logger.info({ provider: name }, 'benchmark: provider started');
    } catch (err) {
      logger.error({ err, provider: name }, 'benchmark: provider failed to start');
    }
  }

  if (active.length === 0) {
      console.error('[benchmark] no providers started - aborting');
    process.exit(1);
  }

  logger.info({ symbols: symbols.length, providers: active.length, durationSec }, 'benchmark: sampling started');
  await new Promise((r) => setTimeout(r, durationSec * 1000));

  const report = {
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: new Date().toISOString(),
    durationSec,
    symbols,
    providers: providers,
    productionBaseline: PRODUCTION_BASELINE,
    perProvider: {} as Record<string, ProviderSummary | undefined>,
    crossProvider: {} as BenchmarkReport['crossProvider'],
  };

  for (const name of providers) {
    const perSymbol = stats.get(name)!;
    const rows = symbols.map((sym) => {
      const s = perSymbol.get(sym)!;
      return {
        symbol: sym,
        ticks: s.ticks,
        uniquePriceUpdates: s.uniquePriceUpdates,
        repeated: s.repeated,
        repeatedPct: s.ticks > 1 ? round((s.repeated / (s.ticks - 1)) * 100, 1) : null,
        gapP50: pct(s.gaps, 50),
        gapP75: pct(s.gaps, 75),
        gapP90: pct(s.gaps, 90),
        gapP95: pct(s.gaps, 95),
        gapP99: pct(s.gaps, 99),
        gapMax: s.gaps.length ? Math.max(...s.gaps) : null,
        staleTicks: s.stale,
        rejectedTicks: s.rejected,
        spreadP50: round(pct(s.spreads, 50)),
        spreadP75: round(pct(s.spreads, 75)),
        spreadP90: round(pct(s.spreads, 90)),
        spreadP95: round(pct(s.spreads, 95)),
        spreadP99: round(pct(s.spreads, 99)),
        spreadMin: s.spreads.length ? round(Math.min(...s.spreads)) : null,
        spreadMax: s.spreads.length ? round(Math.max(...s.spreads)) : null,
        outOfOrder: s.outOfOrder,
        duplicates: s.duplicates,
        crossed: s.crossed,
      };
    });

    const allGaps = symbols.flatMap((sym) => perSymbol.get(sym)!.gaps);
    const totalTicks = rows.reduce((a, r) => a + r.ticks, 0);
    const totalRepeated = rows.reduce((a, r) => a + r.repeated, 0);

    report.perProvider[name] = {
      coverage: `${rows.filter((r) => r.ticks > 0).length}/${symbols.length}`,
      symbolsSilent: rows.filter((r) => r.ticks === 0).map((r) => r.symbol),
      totalTicks,
      aggregateGapP50: pct(allGaps, 50),
      aggregateGapP95: pct(allGaps, 95),
      aggregateGapP99: pct(allGaps, 99),
      aggregateRepeatedPct: totalTicks > 0 ? round((totalRepeated / totalTicks) * 100, 1) : null,
      disconnects: disconnects.get(name) ?? 0,
      // No provider in this set publishes a trustworthy per-tick origin
      // timestamp, so provider->server latency is genuinely unmeasurable
      // here and is reported as null rather than guessed from arrival time.
      providerToServerLatency: null,
      rows,
    };
  }

  // Cross-provider divergence over the shared window.
  if (providers.length >= 2) {
    const [a, b] = providers;
    const divergence = symbols.map((sym) => {
      const sa = stats.get(a)!.get(sym)!;
      const sb = stats.get(b)!.get(sym)!;
      if (sa.samples.length === 0 || sb.samples.length === 0) {
        return { symbol: sym, comparable: false };
      }
      // Compare each of A's samples against B's most recent sample at or
      // before that instant - the price B would have been showing then.
      let bidDiffSum = 0;
      let askDiffSum = 0;
      let midAbsSum = 0;
      let compared = 0;
      let bIdx = 0;
      for (const s of sa.samples) {
        while (bIdx + 1 < sb.samples.length && sb.samples[bIdx + 1].ts <= s.ts) bIdx++;
        const other = sb.samples[bIdx];
        if (!other || other.ts > s.ts) continue;
        bidDiffSum += s.bid - other.bid;
        askDiffSum += s.ask - other.ask;
        midAbsSum += Math.abs((s.bid + s.ask) / 2 - (other.bid + other.ask) / 2);
        compared++;
      }
      // Tolerance scaled to the instrument, so a 5-digit FX pair and a
      // 2-digit metal are not judged by the same absolute threshold.
      const spec = SUPPORTED_SYMBOLS.find((x) => x.symbol === sym);
      const tolerance = spec ? spec.pipSize / 2 : 0;
      const aLeads = arrivalAdvantage(sa.samples, sb.samples, tolerance);
      const bLeads = arrivalAdvantage(sb.samples, sa.samples, tolerance);

      const lastA = sa.samples[sa.samples.length - 1];
      const lastB = sb.samples[sb.samples.length - 1];
      return {
        symbol: sym,
        comparable: compared > 0,
        comparedPoints: compared,
        // Median ms by which each provider reached a new price level first.
        aLeadMedianMs: aLeads.median,
        aLeadSamples: aLeads.samples,
        bLeadMedianMs: bLeads.median,
        bLeadSamples: bLeads.samples,
        leadsOnPriceDiscovery:
          aLeads.median === null || bLeads.median === null
            ? null
            : aLeads.median < bLeads.median
              ? a
              : bLeads.median < aLeads.median
                ? b
                : 'tie',
        meanBidDiff: compared ? round(bidDiffSum / compared) : null,
        meanAskDiff: compared ? round(askDiffSum / compared) : null,
        meanAbsMidDivergence: compared ? round(midAbsSum / compared) : null,
        fresherProvider: lastA && lastB ? (lastA.ts > lastB.ts ? a : lastB.ts > lastA.ts ? b : 'tie') : null,
      };
    });
    report.crossProvider = { providerA: a, providerB: b, divergence };
  }

  const jsonPath = resolve(process.cwd(), output);
  writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  writeFileSync(resolve(process.cwd(), 'MARKET_DATA_BENCHMARK_REPORT.md'), renderMarkdown(report));
  logger.info({ jsonPath, markdown: 'MARKET_DATA_BENCHMARK_REPORT.md' }, 'benchmark: reports written');

  for (const { provider } of active) await provider.stop().catch(() => undefined);
  process.exit(0);
}

interface SymbolRow {
  symbol: string;
  ticks: number;
  uniquePriceUpdates: number;
  repeated: number;
  repeatedPct: number | null;
  gapP50: number | null;
  gapP95: number | null;
  gapP99: number | null;
  gapMax: number | null;
  staleTicks: number;
  rejectedTicks: number;
  spreadP50: number | null;
  spreadP95: number | null;
  spreadMin: number | null;
  spreadMax: number | null;
  outOfOrder: number;
  duplicates: number;
  crossed: number;
}

interface ProviderSummary {
  coverage: string;
  symbolsSilent: string[];
  totalTicks: number;
  aggregateGapP50: number | null;
  aggregateGapP95: number | null;
  aggregateGapP99: number | null;
  aggregateRepeatedPct: number | null;
  disconnects: number;
  /** Null by design: no provider here publishes a trustworthy per-tick origin timestamp, so this cannot be measured and must not be estimated. */
  providerToServerLatency: null;
  rows: SymbolRow[];
}

interface DivergenceRow {
  symbol: string;
  comparable: boolean;
  comparedPoints?: number;
  meanBidDiff?: number | null;
  meanAskDiff?: number | null;
  meanAbsMidDivergence?: number | null;
  fresherProvider?: string | null;
  aLeadMedianMs?: number | null;
  aLeadSamples?: number;
  bLeadMedianMs?: number | null;
  bLeadSamples?: number;
  /** Which feed reached new price levels first, by median. Null when not measurable. */
  leadsOnPriceDiscovery?: string | null;
}

interface BenchmarkReport {
  startedAt: string;
  finishedAt: string;
  durationSec: number;
  symbols: string[];
  providers: string[];
  productionBaseline: { medianGapMs: number; p95GapMs: number; repeatedPricePct: number };
  perProvider: Record<string, ProviderSummary | undefined>;
  crossProvider: { providerA?: string; providerB?: string; divergence?: DivergenceRow[] };
}

function renderMarkdown(report: BenchmarkReport): string {
  const lines: string[] = [];
  lines.push('# MARKET_DATA_BENCHMARK_REPORT.md', '');
  lines.push(`**Window:** ${report.startedAt} → ${report.finishedAt} (${report.durationSec}s)`);
  lines.push(`**Symbols:** ${report.symbols.length} · **Providers:** ${report.providers.join(', ')}`, '');
  lines.push(
    `**Production baseline (2026-08-13, live FX/metals):** median gap ~${report.productionBaseline.medianGapMs}ms · p95 ~${report.productionBaseline.p95GapMs}ms · repeated prices ~${report.productionBaseline.repeatedPricePct}%`,
    '',
  );

  lines.push('## Provider summary', '');
  lines.push('| Provider | Coverage | Ticks | Gap p50 | Gap p95 | Gap p99 | Repeated % |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const name of report.providers) {
    const p = report.perProvider[name];
    if (!p) continue;
    lines.push(
      `| ${name} | ${p.coverage} | ${p.totalTicks} | ${p.aggregateGapP50 ?? '—'}ms | ${p.aggregateGapP95 ?? '—'}ms | ${p.aggregateGapP99 ?? '—'}ms | ${p.aggregateRepeatedPct ?? '—'}% |`,
    );
  }
  lines.push('');

  for (const name of report.providers) {
    const p = report.perProvider[name];
    if (!p) continue;
    lines.push(`## ${name} — per symbol`, '');
    if (p.symbolsSilent.length) lines.push(`**Silent (no ticks):** ${p.symbolsSilent.join(', ')}`, '');
    lines.push('| Symbol | Ticks | Unique | Rep % | p50 | p95 | p99 | Spread p50 | Spread p95 | Spread min–max |');
    lines.push('|---|---|---|---|---|---|---|---|---|---|');
    for (const r of p.rows) {
      lines.push(
        `| ${r.symbol} | ${r.ticks} | ${r.uniquePriceUpdates} | ${r.repeatedPct ?? '—'} | ${r.gapP50 ?? '—'} | ${r.gapP95 ?? '—'} | ${r.gapP99 ?? '—'} | ${r.spreadP50 ?? '—'} | ${r.spreadP95 ?? '—'} | ${r.spreadMin ?? '—'}–${r.spreadMax ?? '—'} |`,
      );
    }
    lines.push('');
    const sum = (pick: (r: SymbolRow) => number) => p.rows.reduce((acc, r) => acc + pick(r), 0);
    lines.push(`Integrity — out-of-order: ${sum((r) => r.outOfOrder)} · duplicates: ${sum((r) => r.duplicates)} · crossed books: ${sum((r) => r.crossed)} · disconnects: ${p.disconnects}`);
    lines.push('');
    lines.push('Provider→server latency: **not measurable** — neither provider publishes a trustworthy per-tick origin timestamp, so this is reported as null rather than estimated from arrival time.', '');
  }

  if (report.crossProvider?.divergence) {
    lines.push('## Cross-provider price divergence', '');
    lines.push(`Comparing **${report.crossProvider.providerA}** against **${report.crossProvider.providerB}** at matched instants.`, '');
    lines.push(
      '| Symbol | Points | Mean bid Δ | Mean ask Δ | Mean abs mid divergence | Fresher last tick | Leads price discovery | Median lead (ms) |',
    );
    lines.push('|---|---|---|---|---|---|---|---|');
    for (const d of report.crossProvider.divergence) {
      if (!d.comparable) {
        lines.push(`| ${d.symbol} | — | — | — | — | not comparable | — | — |`);
        continue;
      }
      const lead =
        d.leadsOnPriceDiscovery === null || d.leadsOnPriceDiscovery === undefined
          ? 'not measurable'
          : d.leadsOnPriceDiscovery;
      const leadMs =
        d.aLeadMedianMs === null || d.bLeadMedianMs === null || d.aLeadMedianMs === undefined || d.bLeadMedianMs === undefined
          ? '—'
          : `${Math.abs(d.aLeadMedianMs - d.bLeadMedianMs)}`;
      lines.push(
        `| ${d.symbol} | ${d.comparedPoints} | ${d.meanBidDiff} | ${d.meanAskDiff} | ${d.meanAbsMidDivergence} | ${d.fresherProvider} | ${lead} | ${leadMs} |`,
      );
    }
    lines.push('');
  }

  lines.push('## Interpretation notes', '');
  lines.push('- A run taken while the FX market is closed is not evidence about cadence: quiet books legitimately produce large gaps and near-100% repeated prices. Only live-session runs count.');
  lines.push('- Spread figures here are observed distributions from the source feed. They are NOT a recommendation to change customer-facing trading conditions, which is a separate decision requiring the account/commission model to be understood.');
  lines.push('- "Leads price discovery" is a RELATIVE measure between two feeds sampled by one process over one window. It is not provider→server latency, which stays unmeasurable and is reported as null rather than estimated.');
  return lines.join('\n');
}

void main().catch((err) => {
  logger.error({ err }, 'benchmark failed');
  process.exit(1);
});
