/**
 * Runs the real market-data service for a fixed window and reports what the
 * PriceAuthority observed alongside the legacy path.
 *
 * This is the evidence-gathering tool for the migration. It deliberately
 * starts the ACTUAL service rather than a stub, so what it measures is the
 * production wiring - provider promotion, tick ingest, shadow comparison and
 * the admin telemetry payload - not a reimplementation of it.
 *
 * Usage:
 *   npm run market-data:soak                 # 60s against the configured provider
 *   SOAK_SECONDS=180 npm run market-data:soak
 *
 * A non-zero divergence count is a STOP signal: it means the same upstream
 * tick produced different observable behavior through the two paths, and the
 * mode must not be advanced to `on` until each one is explained.
 */
import mongoose from 'mongoose';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { marketDataService } from '../modules/market-data/marketData.service';

const SOAK_SECONDS = Number(process.env.SOAK_SECONDS ?? 60);

function pct(n: number, d: number): string {
  return d === 0 ? 'n/a' : `${((n / d) * 100).toFixed(4)}%`;
}

async function main(): Promise<void> {
  if (env.PRICE_AUTHORITY_MODE !== 'shadow') {
    logger.warn(
      { mode: env.PRICE_AUTHORITY_MODE },
      'Soak is most meaningful in shadow mode - only then is the comparison actually recorded',
    );
  }

  await mongoose.connect(env.MONGO_URI);
  await marketDataService.start();

  process.stdout.write(`\nSoaking for ${SOAK_SECONDS}s in mode "${env.PRICE_AUTHORITY_MODE}"...\n`);
  await new Promise((r) => setTimeout(r, SOAK_SECONDS * 1000));

  const t = marketDataService.getPriceAuthorityTelemetry();

  process.stdout.write('\n================ PRICE AUTHORITY SOAK ================\n');
  process.stdout.write(`AUTHORITATIVE PROVIDER: ${t.authoritativeProvider}\n`);
  process.stdout.write(`mode=${t.mode}  authorityGoverns=${t.authorityGoverns}  epoch=${t.authorityEpoch}\n`);
  process.stdout.write(`legacy active=${t.legacyActiveProvider}  authority active=${t.authorityActiveProvider}\n`);
  process.stdout.write(`fallback order: ${t.fallbackOrder.join(' -> ')}\n`);

  process.stdout.write('\n--- providers ---\n');
  for (const p of t.providers) {
    process.stdout.write(
      `${p.provider.padEnd(12)} state=${p.state.padEnd(17)} score=${String(p.healthScore).padStart(3)} ` +
        `ticks=${String(p.ticksReceived).padStart(6)} rejected=${String(p.ticksRejected).padStart(5)} ` +
        `coverage=${p.symbolsCovered}/${p.symbolsExpected} errors=${p.errorCount}\n`,
    );
  }

  process.stdout.write('\n--- ingest integrity ---\n');
  process.stdout.write(`accepted=${t.authorityStats.accepted} rejected=${t.authorityStats.rejected}\n`);
  for (const [reason, count] of Object.entries(t.authorityStats.rejectionsByReason)) {
    process.stdout.write(`  ${reason}: ${count}\n`);
  }

  process.stdout.write('\n--- shadow comparison (legacy vs authority) ---\n');
  const sh = t.shadow;
  process.stdout.write(
    `comparisons=${sh.comparisons} exactMatches=${sh.exactMatches} ` +
      `explained=${sh.explainedDifferences} unexplained=${sh.unexplainedDifferences} ` +
      `(${pct(sh.unexplainedDifferences, sh.comparisons)} unexplained)\n`,
  );
  for (const [outcome, count] of Object.entries(sh.byOutcome)) {
    if (count > 0) process.stdout.write(`  ${outcome}: ${count}\n`);
  }
  if (sh.unexplainedDifferences > 0) {
    process.stdout.write(`\nUNEXPLAINED records (most recent):\n${JSON.stringify(sh.unexplained.slice(-10), null, 2)}\n`);
  }

  process.stdout.write('\n--- per-symbol agreement ---\n');
  process.stdout.write(
    `symbols=${t.symbols.length} withTick=${t.symbols.filter((s) => s.authority).length} ` +
      `unexplained=${t.symbolsUnexplained.length} closedMarketDisplayGap=${t.closedMarketDisplayGap.length}\n`,
  );
  if (t.symbolsUnexplained.length > 0) {
    process.stdout.write(`UNEXPLAINED: ${t.symbolsUnexplained.join(', ')}\n`);
    for (const s of t.symbols.filter((x) => t.symbolsUnexplained.includes(x.symbol))) {
      process.stdout.write(`  ${s.symbol}: ${s.outcome} - ${s.divergenceReason} legacy=${JSON.stringify(s.legacy)} authority=${JSON.stringify(s.authority)}\n`);
    }
  }
  if (t.closedMarketDisplayGap.length > 0) {
    process.stdout.write(
      `\nKNOWN display-only gap on ${t.closedMarketDisplayGap.length} closed-market symbol(s): the legacy path serves a\n` +
        `last-known price the authority does not hold, because closed-market ticks are dropped before ingest.\n` +
        `Neither path permits execution in this state. Must be resolved before mode=on or the terminal\n` +
        `would show no price at all for these symbols while their market is shut.\n`,
    );
  }

  const verdict = t.shadow.unexplainedDifferences === 0 && t.symbolsUnexplained.length === 0;
  process.stdout.write(`\nVERDICT: ${verdict ? 'ZERO DIVERGENCE' : 'DIVERGENCE PRESENT - DO NOT ADVANCE MODE'}\n`);
  process.stdout.write('======================================================\n\n');

  await marketDataService.stop();
  await mongoose.disconnect();
  process.exit(verdict ? 0 : 1);
}

void main().catch((err) => {
  logger.error({ err }, 'Price authority soak failed');
  process.exit(1);
});
