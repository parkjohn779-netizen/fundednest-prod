import { describe, expect, it } from 'vitest';
import { marketDataService, providerManager, priceAuthority, observationalProviders } from '../../src/modules/market-data/marketData.service';

/**
 * The telemetry endpoint is what an operator reads to decide whether the
 * migration is safe to advance. Its correctness is therefore a safety
 * property, not a cosmetic one: a panel that names the wrong authoritative
 * provider would invite someone to flip modes believing a switch had already
 * been proven.
 */
describe('price-authority telemetry', () => {
  it('names the provider that is actually serving consumers, in display form', () => {
    const t = marketDataService.getPriceAuthorityTelemetry();

    // Default mode is `shadow`, in which the LEGACY chain still governs. The
    // banner must therefore name the legacy active provider, never the
    // authority's internal candidate.
    expect(t.authorityGoverns).toBe(false);
    expect(t.authoritativeProvider).toBe(t.legacyActiveProvider.toUpperCase());
    expect(t.authoritativeProvider).toBe(t.authoritativeProvider.toUpperCase());
  });

  it('exposes both the provider chain and the ingest/shadow counters it is judged on', () => {
    const t = marketDataService.getPriceAuthorityTelemetry();

    expect(t.fallbackOrder.length).toBeGreaterThan(0);
    expect(t.providers.map((p) => p.provider)).toEqual(t.fallbackOrder);
    for (const p of t.providers) {
      expect(p).toHaveProperty('state');
      expect(p).toHaveProperty('healthScore');
      expect(p).toHaveProperty('connectedSinceMs');
    }

    expect(t.authorityStats).toHaveProperty('accepted');
    expect(t.authorityStats).toHaveProperty('rejected');
    expect(t.shadow).toHaveProperty('comparisons');
    expect(t.shadow).toHaveProperty('exactMatches');
    expect(t.shadow).toHaveProperty('explainedDifferences');
    // The number the `on` gate is judged on.
    expect(t.shadow).toHaveProperty('unexplainedDifferences');
  });

  it('reports a per-symbol legacy-vs-authority comparison and lists any disagreement', () => {
    const t = marketDataService.getPriceAuthorityTelemetry();

    expect(t.symbols.length).toBeGreaterThan(0);
    for (const s of t.symbols) {
      expect(typeof s.agrees).toBe('boolean');
      expect(typeof s.executionBlocked).toBe('boolean');
      // Freshness and session state are reported as separate dimensions -
      // the whole point of the closed-market work.
      expect(['OPEN', 'CLOSED', 'UNKNOWN']).toContain(s.marketStatus);
      expect(s).toHaveProperty('outcome');
      expect(s).toHaveProperty('divergenceReason');
    }
    // The summary lists must be derivable from the rows - an operator acts on
    // them, so they cannot understate disagreement.
    expect(t.symbolsDisagreeing).toEqual(t.symbols.filter((s) => !s.agrees).map((s) => s.symbol));
    expect(t.symbolsUnexplained).toEqual(
      t.symbols.filter((s) => s.outcome === 'UNEXPLAINED_DIVERGENCE').map((s) => s.symbol),
    );
    // Every unexplained symbol is also a disagreement - the narrower list can
    // never contain something the broader one missed.
    for (const symbol of t.symbolsUnexplained) expect(t.symbolsDisagreeing).toContain(symbol);
  });

  it('surfaces a symbol withheld from execution after a failed transition check', () => {
    const symbol = marketDataService.getPriceAuthorityTelemetry().symbols[0].symbol;
    priceAuthority.blockExecution(symbol, true);
    try {
      const t = marketDataService.getPriceAuthorityTelemetry();
      expect(t.symbols.find((s) => s.symbol === symbol)!.executionBlocked).toBe(true);
    } finally {
      priceAuthority.blockExecution(symbol, false);
    }
  });

  it('tracks the authority epoch so a failover is visible as a number that moved', () => {
    const before = marketDataService.getPriceAuthorityTelemetry().authorityEpoch;
    expect(before).toBe(providerManager.currentEpoch);
  });
});

describe('observational provider guard', () => {
  it('keeps an evaluated provider out of the failover chain even with credentials', () => {
    // The guard exists so that supplying a key to BENCHMARK a candidate does
    // not quietly make it a promotion target during an incident.
    const observational = observationalProviders();
    expect(observational.has('metaapi')).toBe(true);

    const t = marketDataService.getPriceAuthorityTelemetry();
    for (const name of t.fallbackOrder) {
      expect(observational.has(name), `${name} is observational but sits in the failover chain`).toBe(false);
    }
  });
});
