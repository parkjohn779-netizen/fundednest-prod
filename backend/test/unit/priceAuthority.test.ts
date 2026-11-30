import { describe, expect, it, beforeEach } from 'vitest';
import { resolveSymbol, buildSymbolMap } from '../../src/modules/market-data/priceAuthority/symbolResolver';
import { validateTick, classifyFreshness } from '../../src/modules/market-data/priceAuthority/tickValidator';
import { ProviderManager } from '../../src/modules/market-data/priceAuthority/providerManager';
import { PriceAuthority } from '../../src/modules/market-data/priceAuthority/priceAuthority';
import { validateBrokerSpec } from '../../src/modules/market-data/priceAuthority/specValidator';
import { MAX_QUOTE_AGE_MS, MAX_QUOTE_AGE_MS_CRYPTO } from '../../src/modules/market-data/quoteFreshness';

// The catalogue actually read from OANDA_Global-Demo-1 on 2026-08-16.
const OANDA_GLOBAL = [
  'EURUSD.sml', 'GBPUSD.sml', 'USDJPY.sml', 'AUDUSD.sml', 'EURGBP.sml', 'GBPJPY.sml', 'XAUUSD.sml',
  'XAGUSD', 'AUDCAD', 'AUDJPY', 'AUDNZD', 'CADJPY', 'CHFJPY', 'BTCUSD', 'ADAUSD', 'AAPL_CFD.US', 'AU200',
];

describe('symbol resolution (strict, fail-closed)', () => {
  it('resolves exact matches and verified suffixes from the real broker catalogue', () => {
    expect(resolveSymbol('XAGUSD', OANDA_GLOBAL)).toMatchObject({ resolved: true, brokerSymbol: 'XAGUSD', method: 'EXACT' });
    expect(resolveSymbol('XAUUSD', OANDA_GLOBAL)).toMatchObject({ resolved: true, brokerSymbol: 'XAUUSD.sml', method: 'VERIFIED_SUFFIX' });
    expect(resolveSymbol('EURUSD', OANDA_GLOBAL)).toMatchObject({ resolved: true, brokerSymbol: 'EURUSD.sml' });
    expect(resolveSymbol('GBPJPY', OANDA_GLOBAL)).toMatchObject({ resolved: true, brokerSymbol: 'GBPJPY.sml' });
  });

  it('NEVER maps a symbol onto a different instrument that merely shares a prefix', () => {
    // These are the cases that would silently quote the wrong market.
    expect(resolveSymbol('EURUSD', ['EURUSDT'])).toMatchObject({ resolved: false, reason: 'NOT_OFFERED' });
    expect(resolveSymbol('BTCUSD', ['BTCUSDT'])).toMatchObject({ resolved: false, reason: 'NOT_OFFERED' });
    expect(resolveSymbol('XAUUSD', ['XAUUSDX'])).toMatchObject({ resolved: false, reason: 'NOT_OFFERED' });
    expect(resolveSymbol('AUD', ['AUDUSD'])).toMatchObject({ resolved: false, reason: 'NOT_OFFERED' });
  });

  it('refuses unverified suffixes rather than assuming they are the same instrument', () => {
    // '.xyz' is not on the verified list, so this must NOT resolve.
    expect(resolveSymbol('EURUSD', ['EURUSD.xyz'])).toMatchObject({ resolved: false, reason: 'NOT_OFFERED' });
  });

  it('FAILS CLOSED when several verified contract classes are offered', () => {
    const outcome = resolveSymbol('EURUSD', ['EURUSD.m', 'EURUSD.pro', 'EURUSD.raw']);
    expect(outcome.resolved).toBe(false);
    expect(outcome).toMatchObject({ reason: 'AMBIGUOUS' });
    // Choosing between contract classes changes spreads and commissions - a
    // commercial decision, never a silent one.
    expect((outcome as { candidates: string[] }).candidates).toEqual(['EURUSD.m', 'EURUSD.pro', 'EURUSD.raw']);
  });

  it('an explicit verified alias resolves what pattern rules refuse to guess', () => {
    const aliases = { US30: ['US30.cash'] as const };
    expect(resolveSymbol('US30', ['US30.cash'], aliases)).toMatchObject({ resolved: true, method: 'ALIAS' });
    // ...and an alias disambiguates a case that would otherwise fail closed.
    expect(resolveSymbol('EURUSD', ['EURUSD.m', 'EURUSD.pro'], { EURUSD: ['EURUSD.pro'] })).toMatchObject({
      resolved: true,
      brokerSymbol: 'EURUSD.pro',
      method: 'ALIAS',
    });
  });

  it('reports missing symbols instead of silently dropping them', () => {
    const map = buildSymbolMap(['XAUUSD', 'EURUSD', 'NZDCHF'], OANDA_GLOBAL);
    expect(map.toBroker.get('XAUUSD')).toBe('XAUUSD.sml');
    expect(map.toOurs.get('XAUUSD.sml')).toBe('XAUUSD');
    expect(map.unresolved).toEqual([{ symbol: 'NZDCHF', reason: 'NOT_OFFERED', candidates: undefined }]);
  });
});

describe('tick validation', () => {
  const base = { symbol: 'EURUSD', bid: 1.1, ask: 1.1002, provider: 'metaapi', receivedAt: 1_000_000 };

  it('rejects crossed books, malformed prices, and unknown symbols', () => {
    const ctx = { providerEpoch: 1, nextSequence: 1, now: 1_000_000 };
    expect(validateTick({ ...base, bid: 1.2, ask: 1.1 }, ctx)).toMatchObject({ accepted: false, rejection: { reason: 'CROSSED_BOOK' } });
    expect(validateTick({ ...base, bid: NaN }, ctx)).toMatchObject({ accepted: false, rejection: { reason: 'MALFORMED' } });
    expect(validateTick({ ...base, bid: -1 }, ctx)).toMatchObject({ accepted: false, rejection: { reason: 'MALFORMED' } });
    expect(validateTick({ ...base, symbol: 'NOTREAL' }, ctx)).toMatchObject({ accepted: false, rejection: { reason: 'UNKNOWN_SYMBOL' } });
  });

  it('fences a straggler tick carrying an older epoch', () => {
    const previous = validateTick(base, { providerEpoch: 5, nextSequence: 1, now: 1_000_000 });
    expect(previous.accepted).toBe(true);
    const late = validateTick(
      { ...base, provider: 'twelvedata' },
      { providerEpoch: 4, previous: (previous as { tick: never }).tick, nextSequence: 2, now: 1_000_100 },
    );
    expect(late).toMatchObject({ accepted: false, rejection: { reason: 'STALE_EPOCH' } });
  });

  it('rejects an out-of-order tick within the same epoch and provider', () => {
    const first = validateTick({ ...base, providerTimestamp: 1_000_000 }, { providerEpoch: 1, nextSequence: 1, now: 1_000_000 });
    const older = validateTick(
      { ...base, providerTimestamp: 999_000 },
      { providerEpoch: 1, previous: (first as { tick: never }).tick, nextSequence: 2, now: 1_000_100 },
    );
    expect(older).toMatchObject({ accepted: false, rejection: { reason: 'OUT_OF_ORDER' } });
  });

  it('classifies freshness against the EXISTING platform thresholds, not a second definition', () => {
    // Guards against the authority drifting from marketDataService's contract.
    expect(classifyFreshness('EURUSD', MAX_QUOTE_AGE_MS + 1)).toBe('STALE');
    expect(classifyFreshness('EURUSD', 100)).toBe('LIVE');
    // Crypto's generous window is deliberate - live production sampling saw
    // healthy crypto go 38-40s between price changes.
    expect(classifyFreshness('BTCUSD', 40_000)).toBe('DELAYED');
    expect(classifyFreshness('BTCUSD', MAX_QUOTE_AGE_MS_CRYPTO + 1)).toBe('STALE');
  });
});

describe('ProviderManager failover, epoch fencing and recovery hysteresis', () => {
  let mgr: ProviderManager;
  const T0 = 1_000_000;

  beforeEach(() => {
    mgr = new ProviderManager({ priority: ['metaapi', 'twelvedata'], staleAfterMs: 10_000, recoveryHysteresisMs: 120_000 });
    mgr.setExpectedSymbols('metaapi', 1);
    mgr.setExpectedSymbols('twelvedata', 1);
  });

  it('promotes the highest-priority healthy provider and stamps an epoch', () => {
    mgr.setConnected('metaapi', true, T0);
    mgr.recordTick('metaapi', 'EURUSD', T0);
    expect(mgr.active).toBe('metaapi');
    expect(mgr.currentEpoch).toBe(1);
  });

  it('fails over when the primary goes stale, incrementing the epoch', () => {
    mgr.setConnected('metaapi', true, T0);
    mgr.setConnected('twelvedata', true, T0);
    mgr.recordTick('metaapi', 'EURUSD', T0);
    mgr.recordTick('twelvedata', 'EURUSD', T0);
    expect(mgr.active).toBe('metaapi');
    const epochBefore = mgr.currentEpoch;

    // MetaApi goes quiet; Twelve Data keeps ticking.
    const later = T0 + 15_000;
    mgr.recordTick('twelvedata', 'EURUSD', later);
    mgr.reevaluate(later);

    expect(mgr.active).toBe('twelvedata');
    expect(mgr.currentEpoch).toBeGreaterThan(epochBefore);
    const meta = mgr.snapshot(later).find((p) => p.provider === 'metaapi')!;
    expect(meta.state).toBe('STALE');
  });

  it('a recovered provider enters RECOVERING and does NOT retake primary on its first tick', () => {
    mgr.setConnected('metaapi', true, T0);
    mgr.setConnected('twelvedata', true, T0);
    mgr.recordTick('metaapi', 'EURUSD', T0);
    mgr.recordTick('twelvedata', 'EURUSD', T0);

    const failAt = T0 + 15_000;
    mgr.recordTick('twelvedata', 'EURUSD', failAt);
    mgr.reevaluate(failAt);
    expect(mgr.active).toBe('twelvedata');

    // MetaApi comes back and ticks again - must NOT immediately reclaim.
    const recoverAt = failAt + 1_000;
    mgr.recordTick('metaapi', 'EURUSD', recoverAt);
    mgr.recordTick('twelvedata', 'EURUSD', recoverAt);
    mgr.reevaluate(recoverAt);
    expect(mgr.active).toBe('twelvedata');
    expect(mgr.snapshot(recoverAt).find((p) => p.provider === 'metaapi')!.state).toBe('RECOVERING');
  });

  it('promotes the recovered provider only after the full hysteresis window', () => {
    mgr.setConnected('metaapi', true, T0);
    mgr.setConnected('twelvedata', true, T0);
    mgr.recordTick('metaapi', 'EURUSD', T0);
    mgr.recordTick('twelvedata', 'EURUSD', T0);
    const failAt = T0 + 15_000;
    mgr.recordTick('twelvedata', 'EURUSD', failAt);
    mgr.reevaluate(failAt);

    // Keep both ticking steadily through the hysteresis window.
    let t = failAt;
    for (let i = 0; i < 26; i++) {
      t += 5_000;
      mgr.recordTick('metaapi', 'EURUSD', t);
      mgr.recordTick('twelvedata', 'EURUSD', t);
      mgr.reevaluate(t);
    }
    expect(mgr.active).toBe('metaapi');
  });

  it('an error mid-recovery restarts the hysteresis clock, preventing flapping', () => {
    mgr.setConnected('metaapi', true, T0);
    mgr.setConnected('twelvedata', true, T0);
    mgr.recordTick('metaapi', 'EURUSD', T0);
    mgr.recordTick('twelvedata', 'EURUSD', T0);
    const failAt = T0 + 15_000;
    mgr.recordTick('twelvedata', 'EURUSD', failAt);
    mgr.reevaluate(failAt);

    let t = failAt;
    for (let i = 0; i < 15; i++) {
      t += 5_000;
      mgr.recordTick('metaapi', 'EURUSD', t);
      mgr.recordTick('twelvedata', 'EURUSD', t);
      mgr.reevaluate(t);
    }
    // Blip just before it would have qualified.
    mgr.recordError('metaapi', t);
    for (let i = 0; i < 15; i++) {
      t += 5_000;
      mgr.recordTick('metaapi', 'EURUSD', t);
      mgr.recordTick('twelvedata', 'EURUSD', t);
      mgr.reevaluate(t);
    }
    // 75s of clean streak since the error - still short of the 120s window.
    expect(mgr.active).toBe('twelvedata');
  });
});

describe('PriceAuthority as the single canonical state', () => {
  let mgr: ProviderManager;
  let authority: PriceAuthority;
  const T0 = 2_000_000;

  beforeEach(() => {
    mgr = new ProviderManager({ priority: ['metaapi', 'twelvedata'], staleAfterMs: 10_000, recoveryHysteresisMs: 120_000 });
    mgr.setExpectedSymbols('metaapi', 1);
    mgr.setExpectedSymbols('twelvedata', 1);
    authority = new PriceAuthority(mgr);
    mgr.setConnected('metaapi', true, T0);
    mgr.setConnected('twelvedata', true, T0);
  });

  it('accepts ticks only from the authoritative provider', () => {
    mgr.recordTick('metaapi', 'EURUSD', T0);
    const good = authority.ingest({ symbol: 'EURUSD', bid: 1.1, ask: 1.1002, provider: 'metaapi', receivedAt: T0 }, T0);
    expect(good.tick).toBeDefined();

    const shadow = authority.ingest({ symbol: 'EURUSD', bid: 9.9, ask: 9.91, provider: 'twelvedata', receivedAt: T0 }, T0);
    expect(shadow.rejection).toMatchObject({ reason: 'NOT_AUTHORITATIVE_PROVIDER' });
    // The standby's price must never leak into canonical state.
    expect(authority.getTick('EURUSD', T0)!.bid).toBe(1.1);
  });

  it('every consumer reads one identical tick - terminal, execution and risk cannot diverge', () => {
    mgr.recordTick('metaapi', 'EURUSD', T0);
    authority.ingest({ symbol: 'EURUSD', bid: 1.1, ask: 1.1002, provider: 'metaapi', receivedAt: T0 }, T0);

    const forDisplay = authority.getTick('EURUSD', T0);
    const forExecution = authority.getExecutableTick('EURUSD', T0);
    expect(forDisplay!.bid).toBe(forExecution!.bid);
    expect(forDisplay!.ask).toBe(forExecution!.ask);
    expect(forExecution!.provider).toBe('metaapi');
  });

  it('refuses to serve an executable tick once it is stale, but still shows it for display', () => {
    mgr.recordTick('metaapi', 'EURUSD', T0);
    authority.ingest({ symbol: 'EURUSD', bid: 1.1, ask: 1.1002, provider: 'metaapi', receivedAt: T0 }, T0);

    const wayLater = T0 + MAX_QUOTE_AGE_MS + 5_000;
    expect(authority.getExecutableTick('EURUSD', wayLater)).toBeUndefined();
    expect(authority.getTick('EURUSD', wayLater)!.status).toBe('STALE');
  });

  it('a symbol blocked by a critical spec mismatch is never executable', () => {
    mgr.recordTick('metaapi', 'XAUUSD', T0);
    authority.ingest({ symbol: 'XAUUSD', bid: 4375.5, ask: 4377.5, provider: 'metaapi', receivedAt: T0 }, T0);
    expect(authority.getExecutableTick('XAUUSD', T0)).toBeDefined();

    authority.blockExecution('XAUUSD', true);
    expect(authority.getExecutableTick('XAUUSD', T0)).toBeUndefined();
    // Display still works, so the terminal can show why trading is halted.
    expect(authority.getTick('XAUUSD', T0)).toBeDefined();
  });

  it('during failover the authority switches wholesale - no mixed-provider state', () => {
    mgr.recordTick('metaapi', 'EURUSD', T0);
    authority.ingest({ symbol: 'EURUSD', bid: 1.1, ask: 1.1002, provider: 'metaapi', receivedAt: T0 }, T0);

    const failAt = T0 + 15_000;
    mgr.recordTick('twelvedata', 'EURUSD', failAt);
    mgr.reevaluate(failAt);
    expect(mgr.active).toBe('twelvedata');

    authority.ingest({ symbol: 'EURUSD', bid: 1.2, ask: 1.2002, provider: 'twelvedata', receivedAt: failAt }, failAt);
    const after = authority.getTick('EURUSD', failAt)!;
    expect(after.provider).toBe('twelvedata');
    expect(after.bid).toBe(1.2);

    // A straggler from the demoted provider must not resurrect old prices.
    const straggler = authority.ingest(
      { symbol: 'EURUSD', bid: 1.1, ask: 1.1002, provider: 'metaapi', receivedAt: failAt + 10 },
      failAt + 10,
    );
    expect(straggler.rejection).toMatchObject({ reason: 'NOT_AUTHORITATIVE_PROVIDER' });
    expect(authority.getTick('EURUSD', failAt + 10)!.bid).toBe(1.2);
  });
});

describe('broker spec validation', () => {
  it('passes when contract size matches our internal spec (verified live for XAUUSD)', () => {
    const result = validateBrokerSpec('XAUUSD', 'XAUUSD.sml', { symbol: 'XAUUSD.sml', contractSize: 100, digits: 3 });
    expect(result.compatibility).not.toBe('EXECUTION_BLOCKED');
    expect(result.blocksExecution).toBe(false);
    expect(result.checks.find((c) => c.field === 'contractSize')!.severity).toBe('MATCH');
  });

  it('a contract-size mismatch is CRITICAL and blocks execution for that symbol', () => {
    // Broker quoting 1oz gold while we price 100oz would misprice every gold
    // trade by 100x with entirely plausible-looking prices.
    const result = validateBrokerSpec('XAUUSD', 'XAUUSD.sml', { symbol: 'XAUUSD.sml', contractSize: 1 });
    expect(result.compatibility).toBe('EXECUTION_BLOCKED');
    expect(result.blocksExecution).toBe(true);
  });

  it('a broker quoting FINER precision than us is a warning, not a trading halt', () => {
    // Extra decimals we round away for display cost nothing; missing decimals
    // we depend on would be critical (covered separately).
    const result = validateBrokerSpec('EURUSD', 'EURUSD.sml', { symbol: 'EURUSD.sml', contractSize: 100000, digits: 6 });
    expect(result.compatibility).toBe('WARNING');
    expect(result.blocksExecution).toBe(false);
  });

  it('a symbol with no internal spec is critical - we could not price it', () => {
    const result = validateBrokerSpec('NOTREAL', 'NOTREAL', { symbol: 'NOTREAL' });
    expect(result.compatibility).toBe('EXECUTION_BLOCKED');
    expect(result.blocksExecution).toBe(true);
  });
});
