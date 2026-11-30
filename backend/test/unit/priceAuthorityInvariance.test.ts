import { describe, expect, it, beforeEach } from 'vitest';
import { ProviderManager } from '../../src/modules/market-data/priceAuthority/providerManager';
import { PriceAuthority } from '../../src/modules/market-data/priceAuthority/priceAuthority';
import { ShadowComparator } from '../../src/modules/market-data/priceAuthority/shadowComparator';
import { validateProviderTransition } from '../../src/modules/market-data/priceAuthority/transitionValidator';
import { resolveMarketStatus } from '../../src/modules/market-data/priceAuthority/tickValidator';
import { validateBrokerSpec } from '../../src/modules/market-data/priceAuthority/specValidator';
import { MAX_QUOTE_AGE_MS } from '../../src/modules/market-data/quoteFreshness';
import { computePnl } from '../../src/modules/trading/pnl.util';
import { getSymbolSpec } from '../../src/modules/market-data/symbols';
import { Quote } from '../../src/modules/market-data/types';

/**
 * Reference implementation of the LEGACY read path, copied verbatim in
 * behavior from marketData.service's pre-migration accessors. Any divergence
 * between this and the authority is a migration defect.
 */
function legacyQuote(store: Map<string, Quote>, symbol: string): Quote | undefined {
  return store.get(symbol);
}
function legacyFreshQuote(store: Map<string, Quote>, symbol: string, now: number): Quote | undefined {
  const q = store.get(symbol);
  if (!q) return undefined;
  const maxAge = getSymbolSpec(symbol).category === 'crypto' ? 90_000 : MAX_QUOTE_AGE_MS;
  if (now - q.timestamp > maxAge) return undefined;
  return q;
}

const T0 = 1_800_000_000_000;

function makeAuthority() {
  const mgr = new ProviderManager({ priority: ['twelvedata', 'metaapi'], staleAfterMs: 20_000, recoveryHysteresisMs: 120_000 });
  mgr.setExpectedSymbols('twelvedata', 3);
  mgr.setExpectedSymbols('metaapi', 3);
  mgr.setConnected('twelvedata', true, T0);
  const authority = new PriceAuthority(mgr);
  return { mgr, authority };
}

describe('execution invariance: legacy path vs PriceAuthority', () => {
  const cases = [
    { symbol: 'EURUSD', bid: 1.15668, ask: 1.15684 },
    { symbol: 'XAUUSD', bid: 4375.47282, ask: 4375.72282 },
    { symbol: 'USDJPY', bid: 159.313, ask: 159.328 },
  ];

  it('produces identical bid/ask for every symbol', () => {
    const { authority } = makeAuthority();
    const store = new Map<string, Quote>();

    for (const c of cases) {
      store.set(c.symbol, { symbol: c.symbol, bid: c.bid, ask: c.ask, timestamp: T0 });
      authority.ingest({ symbol: c.symbol, bid: c.bid, ask: c.ask, provider: 'twelvedata', providerTimestamp: T0, receivedAt: T0 }, T0);
    }

    for (const c of cases) {
      const legacy = legacyQuote(store, c.symbol)!;
      const auth = authority.getTick(c.symbol, T0)!;
      expect(auth.bid).toBe(legacy.bid);
      expect(auth.ask).toBe(legacy.ask);
    }
  });

  it('produces identical BUY/SELL entry and close prices', () => {
    const { authority } = makeAuthority();
    const store = new Map<string, Quote>();
    for (const c of cases) {
      store.set(c.symbol, { symbol: c.symbol, bid: c.bid, ask: c.ask, timestamp: T0 });
      authority.ingest({ symbol: c.symbol, bid: c.bid, ask: c.ask, provider: 'twelvedata', providerTimestamp: T0, receivedAt: T0 }, T0);
    }

    for (const c of cases) {
      const legacy = legacyFreshQuote(store, c.symbol, T0)!;
      const auth = authority.getExecutableTick(c.symbol, T0)!;
      // The platform's execution convention: buy fills at ask, sell at bid;
      // closes are the reverse. Both paths must produce the same four prices.
      expect(auth.ask).toBe(legacy.ask); // BUY entry
      expect(auth.bid).toBe(legacy.bid); // SELL entry
      expect(auth.bid).toBe(legacy.bid); // BUY close
      expect(auth.ask).toBe(legacy.ask); // SELL close
    }
  });

  it('produces identical floating P&L, equity and risk-engine inputs', () => {
    const { authority } = makeAuthority();
    const store = new Map<string, Quote>();
    const symbol = 'XAUUSD';
    const bid = 4380.5;
    const ask = 4382.47;
    store.set(symbol, { symbol, bid, ask, timestamp: T0 });
    authority.ingest({ symbol, bid, ask, provider: 'twelvedata', providerTimestamp: T0, receivedAt: T0 }, T0);

    const spec = getSymbolSpec(symbol);
    const openPrice = 4375.0;
    const lots = 0.5;
    const balance = 10_000;

    const legacyClose = legacyFreshQuote(store, symbol, T0)!.bid; // closing a buy fills at bid
    const authClose = authority.getExecutableTick(symbol, T0)!.bid;

    const legacyPnl = computePnl('buy', openPrice, legacyClose, lots, spec.contractSize, 1);
    const authPnl = computePnl('buy', openPrice, authClose, lots, spec.contractSize, 1);
    expect(authPnl).toBe(legacyPnl);

    // Equity, and therefore every drawdown input derived from it.
    const legacyEquity = balance + legacyPnl;
    const authEquity = balance + authPnl;
    expect(authEquity).toBe(legacyEquity);

    // Daily-loss and max-drawdown inputs are pure functions of equity, so
    // identical equity guarantees identical rule evaluation.
    const dayStartEquity = 10_500;
    expect(dayStartEquity - authEquity).toBe(dayStartEquity - legacyEquity);
    const initialBalance = 10_000;
    expect(initialBalance - authEquity).toBe(initialBalance - legacyEquity);
  });

  it('agrees on SL and TP trigger decisions', () => {
    const { authority } = makeAuthority();
    const store = new Map<string, Quote>();
    const symbol = 'EURUSD';
    const bid = 1.14;
    const ask = 1.1402;
    store.set(symbol, { symbol, bid, ask, timestamp: T0 });
    authority.ingest({ symbol, bid, ask, provider: 'twelvedata', providerTimestamp: T0, receivedAt: T0 }, T0);

    const stopLoss = 1.1405;
    const takeProfit = 1.139;
    // positionMonitor evaluates a buy's exits against bid.
    const legacyBid = legacyFreshQuote(store, symbol, T0)!.bid;
    const authBid = authority.getExecutableTick(symbol, T0)!.bid;

    expect(authBid <= stopLoss).toBe(legacyBid <= stopLoss);
    expect(authBid >= takeProfit).toBe(legacyBid >= takeProfit);
  });

  it('agrees on execution refusal exactly at the staleness boundary', () => {
    const { authority } = makeAuthority();
    const store = new Map<string, Quote>();
    const symbol = 'EURUSD';
    store.set(symbol, { symbol, bid: 1.14, ask: 1.1402, timestamp: T0 });
    authority.ingest({ symbol, bid: 1.14, ask: 1.1402, provider: 'twelvedata', providerTimestamp: T0, receivedAt: T0 }, T0);

    for (const offset of [0, MAX_QUOTE_AGE_MS - 1, MAX_QUOTE_AGE_MS, MAX_QUOTE_AGE_MS + 1, MAX_QUOTE_AGE_MS * 2]) {
      const now = T0 + offset;
      const legacyOk = Boolean(legacyFreshQuote(store, symbol, now));
      const authOk = Boolean(authority.getExecutableTick(symbol, now));
      expect(authOk, `divergence at age ${offset}ms`).toBe(legacyOk);
    }
  });

  it('shadow comparator reports ZERO divergence when both paths see the same tick', () => {
    const { authority } = makeAuthority();
    const shadow = new ShadowComparator();
    const store = new Map<string, Quote>();

    let t = T0;
    for (let i = 0; i < 200; i++) {
      t += 250;
      const symbol = cases[i % cases.length].symbol;
      const bid = cases[i % cases.length].bid + i * 0.00001;
      const ask = bid + 0.0002;
      store.set(symbol, { symbol, bid, ask, timestamp: t });
      authority.ingest({ symbol, bid, ask, provider: 'twelvedata', providerTimestamp: t, receivedAt: t }, t);
      shadow.compare({
        symbol,
        legacyDisplay: legacyQuote(store, symbol),
        authorityDisplay: authority.getDisplayTick(symbol, t),
        legacyExecutable: legacyFreshQuote(store, symbol, t),
        authorityExecutable: authority.getExecutableTick(symbol, t),
        marketStatus: resolveMarketStatus(symbol, t),
        now: t,
      });
    }

    const stats = shadow.getStats();
    expect(stats.comparisons).toBe(200);
    expect(
      stats.unexplainedDifferences,
      `unexpected divergence: ${JSON.stringify(stats.unexplained)}`,
    ).toBe(0);
    // T0 is a Friday 08:00 UTC - a live session - so every comparison should
    // be an exact match rather than merely "explained".
    expect(stats.exactMatches).toBe(200);
  });
});

describe('open positions across a provider transition', () => {
  let mgr: ProviderManager;
  let authority: PriceAuthority;

  beforeEach(() => {
    ({ mgr, authority } = makeAuthority());
    mgr.setConnected('metaapi', true, T0);
  });

  it('keeps pricing continuous and equity stable across a failover', () => {
    const symbol = 'EURUSD';
    // Position open under the primary.
    authority.ingest({ symbol, bid: 1.14, ask: 1.1402, provider: 'twelvedata', providerTimestamp: T0, receivedAt: T0 }, T0);
    const openPrice = 1.14;
    const spec = getSymbolSpec(symbol);
    const beforePnl = computePnl('buy', openPrice, authority.getExecutableTick(symbol, T0)!.bid, 1, spec.contractSize, 1);

    // Primary goes silent; standby takes over at a materially identical price.
    const failAt = T0 + 25_000;
    mgr.recordTick('metaapi', symbol, failAt);
    mgr.reevaluate(failAt);
    expect(mgr.active).toBe('metaapi');

    authority.ingest({ symbol, bid: 1.1401, ask: 1.1403, provider: 'metaapi', providerTimestamp: failAt, receivedAt: failAt }, failAt);
    const after = authority.getExecutableTick(symbol, failAt)!;
    expect(after.provider).toBe('metaapi');

    const afterPnl = computePnl('buy', openPrice, after.bid, 1, spec.contractSize, 1);
    // Equity moved by one pip of genuine market movement, not by a provider
    // artefact - the switch itself must not create a jump.
    expect(Math.abs(afterPnl - beforePnl)).toBeLessThan(20);
  });

  it('a straggler from the demoted provider cannot re-mark an open position', () => {
    const symbol = 'EURUSD';
    authority.ingest({ symbol, bid: 1.14, ask: 1.1402, provider: 'twelvedata', providerTimestamp: T0, receivedAt: T0 }, T0);

    const failAt = T0 + 25_000;
    mgr.recordTick('metaapi', symbol, failAt);
    mgr.reevaluate(failAt);
    authority.ingest({ symbol, bid: 1.1401, ask: 1.1403, provider: 'metaapi', providerTimestamp: failAt, receivedAt: failAt }, failAt);

    // Old provider wakes up and pushes a much older price.
    const straggler = authority.ingest(
      { symbol, bid: 1.1200, ask: 1.1202, provider: 'twelvedata', providerTimestamp: failAt + 5, receivedAt: failAt + 5 },
      failAt + 5,
    );
    expect(straggler.rejection?.reason).toBe('NOT_AUTHORITATIVE_PROVIDER');
    // A 200-pip phantom move would have mass-triggered stop losses.
    expect(authority.getTick(symbol, failAt + 5)!.bid).toBe(1.1401);
  });

  it('blocks the switch when the incoming feed is discontinuous', () => {
    const outgoing = new Map([['EURUSD', { symbol: 'EURUSD', bid: 1.14, ask: 1.1402, timestamp: T0 }]]);
    // Incoming provider is 4% away - impossible between two live FX feeds.
    const incoming = new Map([['EURUSD', { symbol: 'EURUSD', bid: 1.1856, ask: 1.1858, timestamp: T0 + 1000 }]]);

    const result = validateProviderTransition(outgoing, incoming);
    expect(result.verdict).toBe('FAILOVER_PRICE_VALIDATION_REQUIRED');
    expect(result.checks[0].reason).toBe('EXTREME_BID_DIVERGENCE');
    expect(result.blockedSymbols).toContain('EURUSD');
  });

  it('uses asset-class-aware tolerance - a crypto move that is fine would be impossible on FX', () => {
    const move = (symbol: string, from: number, to: number) =>
      validateProviderTransition(
        new Map([[symbol, { symbol, bid: from, ask: from * 1.0002, timestamp: T0 }]]),
        new Map([[symbol, { symbol, bid: to, ask: to * 1.0002, timestamp: T0 + 1000 }]]),
      ).verdict;

    // ~1% divergence: routine for crypto, impossible for FX.
    expect(move('BTCUSD', 63000, 63630)).toBe('SAFE');
    expect(move('EURUSD', 1.14, 1.1514)).toBe('FAILOVER_PRICE_VALIDATION_REQUIRED');
  });

  it('rejects crossed, non-positive, impossible-spread and time-regressed transitions', () => {
    const at = (q: { bid: number; ask: number; timestamp?: number }) =>
      validateProviderTransition(
        new Map([['EURUSD', { symbol: 'EURUSD', bid: 1.14, ask: 1.1402, timestamp: T0 }]]),
        new Map([['EURUSD', { symbol: 'EURUSD', bid: q.bid, ask: q.ask, timestamp: q.timestamp ?? T0 + 1000 }]]),
      ).checks[0].reason;

    expect(at({ bid: 1.1402, ask: 1.14 })).toBe('CROSSED_MARKET');
    expect(at({ bid: 0, ask: 1.14 })).toBe('NON_POSITIVE_PRICE');
    expect(at({ bid: 1.14, ask: 1.15 })).toBe('IMPOSSIBLE_SPREAD');
    expect(at({ bid: 1.14, ask: 1.1402, timestamp: T0 - 1 })).toBe('TIMESTAMP_REGRESSION');
  });
});

describe('spec compatibility classification', () => {
  it('the live-verified XAUUSD.sml metadata is COMPATIBLE', () => {
    const r = validateBrokerSpec('XAUUSD', 'XAUUSD.sml', { symbol: 'XAUUSD.sml', contractSize: 100, digits: 2 });
    expect(r.compatibility).toBe('COMPATIBLE');
    expect(r.blocksExecution).toBe(false);
  });

  it('broker execution constraints we deliberately override do not block trading', () => {
    const r = validateBrokerSpec('XAUUSD', 'XAUUSD.sml', {
      symbol: 'XAUUSD.sml',
      contractSize: 100,
      digits: 2,
      maxVolume: 500,
      swapLong: -12,
      marginRate: 0.05,
      volumeStep: 0.01,
      minVolume: 0.01,
    });
    expect(r.compatibility).toBe('COMPATIBLE_WITH_PLATFORM_OVERRIDE');
    expect(r.blocksExecution).toBe(false);
  });

  it('financially critical mismatches block execution', () => {
    expect(validateBrokerSpec('XAUUSD', 'X', { symbol: 'X', contractSize: 1 }).compatibility).toBe('EXECUTION_BLOCKED');
    // Coarser precision than we normalize to.
    expect(validateBrokerSpec('EURUSD', 'X', { symbol: 'X', contractSize: 100000, digits: 2 }).compatibility).toBe('EXECUTION_BLOCKED');
    // Wrong denomination currency.
    expect(validateBrokerSpec('EURUSD', 'X', { symbol: 'X', contractSize: 100000, quoteCurrency: 'GBP' }).compatibility).toBe('EXECUTION_BLOCKED');
    // Tick value inconsistent with contract size.
    expect(validateBrokerSpec('XAUUSD', 'X', { symbol: 'X', contractSize: 100, tickValue: 0.01 }).compatibility).toBe('EXECUTION_BLOCKED');
  });

  it('a broker minimum volume above our minimum lot is treated as an integrity signal', () => {
    const r = validateBrokerSpec('XAUUSD', 'X', { symbol: 'X', contractSize: 100, minVolume: 1 });
    expect(r.compatibility).toBe('EXECUTION_BLOCKED');
    expect(r.checks.find((c) => c.field === 'minVolume')!.severity).toBe('HIGH');
  });
});
