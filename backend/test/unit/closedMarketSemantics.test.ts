import { describe, expect, it } from 'vitest';
import { ProviderManager } from '../../src/modules/market-data/priceAuthority/providerManager';
import { PriceAuthority } from '../../src/modules/market-data/priceAuthority/priceAuthority';
import { resolveMarketStatus } from '../../src/modules/market-data/priceAuthority/tickValidator';
import { MAX_QUOTE_AGE_MS } from '../../src/modules/market-data/quoteFreshness';

/**
 * The platform's forex week (weekendHolding.rules): closed from Friday
 * 21:00 UTC, reopen Sunday 22:00 UTC. These fixed instants are chosen so the
 * tests assert against the real session calendar rather than a copy of it.
 */
const FRIDAY_OPEN = Date.UTC(2026, 7, 14, 20, 30); // Fri 14 Aug 2026 20:30 UTC - market open
const FRIDAY_CLOSE = Date.UTC(2026, 7, 14, 21, 0); // exact close boundary
const SATURDAY = Date.UTC(2026, 7, 15, 12, 0); // deep in the weekend
const SUNDAY_PRE_OPEN = Date.UTC(2026, 7, 16, 21, 59); // one minute before reopen
const SUNDAY_OPEN = Date.UTC(2026, 7, 16, 22, 0); // exact reopen boundary

function makeAuthority(connectedAt: number) {
  const mgr = new ProviderManager({ priority: ['twelvedata', 'metaapi'], staleAfterMs: 20_000 });
  // One expected symbol: each test below exercises a single instrument, and
  // the coverage gate would otherwise hold the provider at DEGRADED and
  // reject every tick for reasons unrelated to session semantics.
  mgr.setExpectedSymbols('twelvedata', 1);
  mgr.setExpectedSymbols('metaapi', 1);
  mgr.setConnected('twelvedata', true, connectedAt);
  return { mgr, authority: new PriceAuthority(mgr) };
}

function ingestXauusd(authority: PriceAuthority, at: number, bid = 4375.4, ask = 4375.65) {
  return authority.ingest(
    { symbol: 'XAUUSD', bid, ask, provider: 'twelvedata', providerTimestamp: at, receivedAt: at },
    at,
  );
}

describe('market session calendar', () => {
  it('reflects the platform’s single source of session truth, not a second copy', () => {
    expect(resolveMarketStatus('XAUUSD', FRIDAY_OPEN)).toBe('OPEN');
    expect(resolveMarketStatus('XAUUSD', FRIDAY_CLOSE)).toBe('CLOSED');
    expect(resolveMarketStatus('XAUUSD', SATURDAY)).toBe('CLOSED');
    expect(resolveMarketStatus('XAUUSD', SUNDAY_PRE_OPEN)).toBe('CLOSED');
    expect(resolveMarketStatus('XAUUSD', SUNDAY_OPEN)).toBe('OPEN');
    // Crypto never closes.
    expect(resolveMarketStatus('BTCUSD', SATURDAY)).toBe('OPEN');
  });

  it('an unknown symbol is UNKNOWN, never OPEN by default', () => {
    expect(resolveMarketStatus('NOTREAL', FRIDAY_OPEN)).toBe('UNKNOWN');
  });
});

describe('Test A - last known quote survives the close', () => {
  it('display keeps the final quote; execution returns MARKET_CLOSED', () => {
    const { authority } = makeAuthority(FRIDAY_OPEN);
    ingestXauusd(authority, FRIDAY_OPEN);

    // While open: both work.
    const openDisplay = authority.getDisplayTick('XAUUSD', FRIDAY_OPEN)!;
    expect(openDisplay.marketStatus).toBe('OPEN');
    expect(openDisplay.executionEligible).toBe(true);
    expect(authority.getExecutableTick('XAUUSD', FRIDAY_OPEN)).toBeDefined();

    // After the close: the price is still shown, but is not tradeable.
    const closedDisplay = authority.getDisplayTick('XAUUSD', SATURDAY)!;
    expect(closedDisplay.bid).toBe(4375.4);
    expect(closedDisplay.ask).toBe(4375.65);
    expect(closedDisplay.marketStatus).toBe('CLOSED');
    expect(closedDisplay.executionEligible).toBe(false);
    expect(closedDisplay.executionBlockReason).toBe('MARKET_CLOSED');

    expect(authority.getExecutableTick('XAUUSD', SATURDAY)).toBeUndefined();
    expect(authority.getExecutionBlockReason('XAUUSD', SATURDAY)).toBe('MARKET_CLOSED');
  });

  it('classifies the held price as LAST_KNOWN, not STALE - a shut session is not a fault', () => {
    const { authority } = makeAuthority(FRIDAY_OPEN);
    ingestXauusd(authority, FRIDAY_OPEN);
    expect(authority.getDisplayTick('XAUUSD', SATURDAY)!.status).toBe('LAST_KNOWN');
  });
});

describe('Test B - weekend keep-alive must not manufacture executability', () => {
  it('a fresh timestamp during a closed session never unlocks execution', () => {
    const { authority } = makeAuthority(FRIDAY_OPEN);
    ingestXauusd(authority, FRIDAY_OPEN);

    // The provider re-sends the same price with a brand-new timestamp - the
    // exact shape of a weekend heartbeat. It is maximally "fresh".
    const keepAlive = ingestXauusd(authority, SATURDAY);
    expect(keepAlive.tick).toBeDefined();

    const display = authority.getDisplayTick('XAUUSD', SATURDAY)!;
    expect(display.quoteAgeMs).toBe(0); // genuinely fresh by age
    expect(display.marketStatus).toBe('CLOSED');
    // ...and still not executable. This is the whole point: freshness must
    // not be able to satisfy the market-open requirement.
    expect(display.executionEligible).toBe(false);
    expect(display.executionBlockReason).toBe('MARKET_CLOSED');
    expect(authority.getExecutableTick('XAUUSD', SATURDAY)).toBeUndefined();
  });

  it('the keep-alive does not reset the executable freshness clock for the reopen', () => {
    const { authority, mgr } = makeAuthority(FRIDAY_OPEN);
    ingestXauusd(authority, FRIDAY_OPEN);
    ingestXauusd(authority, SATURDAY); // keep-alive mid-weekend
    mgr.recordTick('twelvedata', 'XAUUSD', SUNDAY_OPEN);

    // At reopen, no NEW tick has arrived. The Saturday keep-alive is now
    // hours old, so execution stays refused on staleness - it must not have
    // banked freshness credit that survives into the open session.
    expect(authority.getExecutableTick('XAUUSD', SUNDAY_OPEN)).toBeUndefined();
    expect(authority.getExecutionBlockReason('XAUUSD', SUNDAY_OPEN)).toBe('STALE_QUOTE');
  });
});

describe('Test C - market reopens', () => {
  it('a genuine live tick after the open restores both display and execution', () => {
    const { authority, mgr } = makeAuthority(FRIDAY_OPEN);
    ingestXauusd(authority, FRIDAY_OPEN);
    expect(authority.getExecutableTick('XAUUSD', SUNDAY_PRE_OPEN)).toBeUndefined();

    mgr.recordTick('twelvedata', 'XAUUSD', SUNDAY_OPEN);
    ingestXauusd(authority, SUNDAY_OPEN, 4380.1, 4380.35);

    const display = authority.getDisplayTick('XAUUSD', SUNDAY_OPEN)!;
    expect(display.bid).toBe(4380.1);
    expect(display.marketStatus).toBe('OPEN');
    expect(display.status).toBe('LIVE');
    expect(display.executionEligible).toBe(true);
    expect(authority.getExecutableTick('XAUUSD', SUNDAY_OPEN)).toBeDefined();
  });
});

describe('Test D - a very old close price', () => {
  it('displays as LAST_KNOWN but remains unexecutable however long it sits', () => {
    const { authority } = makeAuthority(FRIDAY_OPEN);
    ingestXauusd(authority, FRIDAY_OPEN);

    // ~49 hours later, still inside the weekend.
    const display = authority.getDisplayTick('XAUUSD', SUNDAY_PRE_OPEN)!;
    expect(display.quoteAgeMs).toBeGreaterThan(24 * 3_600_000);
    expect(display.status).toBe('LAST_KNOWN');
    expect(display.bid).toBe(4375.4);
    expect(display.executionEligible).toBe(false);
    expect(authority.getExecutableTick('XAUUSD', SUNDAY_PRE_OPEN)).toBeUndefined();
  });
});

describe('Test E - provider failover during a closed session', () => {
  it('no provider switch can make a shut market executable', () => {
    const { authority, mgr } = makeAuthority(FRIDAY_OPEN);
    mgr.setConnected('metaapi', true, FRIDAY_OPEN);
    ingestXauusd(authority, FRIDAY_OPEN);

    // Primary goes silent during the weekend; the standby takes over.
    mgr.recordTick('metaapi', 'XAUUSD', SATURDAY);
    mgr.reevaluate(SATURDAY);
    expect(mgr.active).toBe('metaapi');

    authority.ingest(
      { symbol: 'XAUUSD', bid: 4375.4, ask: 4375.65, provider: 'metaapi', providerTimestamp: SATURDAY, receivedAt: SATURDAY },
      SATURDAY,
    );

    const display = authority.getDisplayTick('XAUUSD', SATURDAY)!;
    expect(display.provider).toBe('metaapi');
    expect(display.marketStatus).toBe('CLOSED');
    expect(display.executionEligible).toBe(false);
    expect(display.executionBlockReason).toBe('MARKET_CLOSED');
    expect(authority.getExecutableTick('XAUUSD', SATURDAY)).toBeUndefined();
  });

  it('the epoch bump from a failover does not reopen the market either', () => {
    const { authority, mgr } = makeAuthority(FRIDAY_OPEN);
    mgr.setConnected('metaapi', true, FRIDAY_OPEN);
    ingestXauusd(authority, FRIDAY_OPEN);
    const epochBefore = mgr.currentEpoch;

    mgr.recordTick('metaapi', 'XAUUSD', SATURDAY);
    mgr.reevaluate(SATURDAY);
    expect(mgr.currentEpoch).toBeGreaterThan(epochBefore);

    expect(authority.getExecutableTick('XAUUSD', SATURDAY)).toBeUndefined();
  });
});

describe('Test F - exact session boundaries', () => {
  it('the close boundary flips execution off on the same held tick', () => {
    const { authority } = makeAuthority(FRIDAY_OPEN);
    // A tick one second before the close, so freshness is not the variable
    // under test at either instant.
    ingestXauusd(authority, FRIDAY_CLOSE - 1_000);

    const justBefore = authority.getDisplayTick('XAUUSD', FRIDAY_CLOSE - 1)!;
    expect(justBefore.marketStatus).toBe('OPEN');
    expect(justBefore.executionEligible).toBe(true);

    const atClose = authority.getDisplayTick('XAUUSD', FRIDAY_CLOSE)!;
    expect(atClose.marketStatus).toBe('CLOSED');
    expect(atClose.executionEligible).toBe(false);
    expect(atClose.executionBlockReason).toBe('MARKET_CLOSED');
    // Same price on both sides of the boundary - only tradeability moved.
    expect(atClose.bid).toBe(justBefore.bid);
  });

  it('the reopen boundary allows execution only once a fresh tick exists', () => {
    const { authority, mgr } = makeAuthority(FRIDAY_OPEN);

    // A tick timestamped exactly at the reopen instant.
    mgr.recordTick('twelvedata', 'XAUUSD', SUNDAY_OPEN);
    ingestXauusd(authority, SUNDAY_OPEN);

    expect(authority.getDisplayTick('XAUUSD', SUNDAY_OPEN - 1)!.marketStatus).toBe('CLOSED');
    expect(authority.getExecutableTick('XAUUSD', SUNDAY_OPEN - 1)).toBeUndefined();

    expect(authority.getDisplayTick('XAUUSD', SUNDAY_OPEN)!.marketStatus).toBe('OPEN');
    expect(authority.getExecutableTick('XAUUSD', SUNDAY_OPEN)).toBeDefined();

    // And it still ages out normally once open.
    expect(authority.getExecutableTick('XAUUSD', SUNDAY_OPEN + MAX_QUOTE_AGE_MS + 1)).toBeUndefined();
  });
});

describe('crypto is unaffected by the forex session gate', () => {
  it('remains executable through the forex weekend', () => {
    const { authority, mgr } = makeAuthority(SATURDAY);
    mgr.recordTick('twelvedata', 'BTCUSD', SATURDAY);
    authority.ingest(
      { symbol: 'BTCUSD', bid: 63_000, ask: 63_012, provider: 'twelvedata', providerTimestamp: SATURDAY, receivedAt: SATURDAY },
      SATURDAY,
    );

    const display = authority.getDisplayTick('BTCUSD', SATURDAY)!;
    expect(display.marketStatus).toBe('OPEN');
    expect(display.executionEligible).toBe(true);
    expect(authority.getExecutableTick('BTCUSD', SATURDAY)).toBeDefined();
  });
});

describe('zero-spread quotes are not a tradeable market', () => {
  // Measured on the live MetaApi feed 2026-08-17: bid == ask on the median
  // tick for every major pair sampled. isSaneQuote permits bid <= ask, so
  // the authority is where this has to be caught.
  it('rejects a zero-spread forex tick', () => {
    const { authority } = makeAuthority(FRIDAY_OPEN);
    const r = authority.ingest(
      { symbol: 'EURUSD', bid: 1.15884, ask: 1.15884, provider: 'twelvedata', providerTimestamp: FRIDAY_OPEN, receivedAt: FRIDAY_OPEN },
      FRIDAY_OPEN,
    );
    expect(r.tick).toBeUndefined();
    expect(r.rejection?.reason).toBe('ZERO_SPREAD');
  });

  it('rejects a zero-spread metal tick', () => {
    const { authority } = makeAuthority(FRIDAY_OPEN);
    const r = ingestXauusd(authority, FRIDAY_OPEN, 4375.4, 4375.4);
    expect(r.rejection?.reason).toBe('ZERO_SPREAD');
  });

  it('allows crypto, where genuinely zero-spread books do occur', () => {
    const { authority, mgr } = makeAuthority(SATURDAY);
    mgr.recordTick('twelvedata', 'BTCUSD', SATURDAY);
    const r = authority.ingest(
      { symbol: 'BTCUSD', bid: 63_567.32, ask: 63_567.32, provider: 'twelvedata', providerTimestamp: SATURDAY, receivedAt: SATURDAY },
      SATURDAY,
    );
    expect(r.rejection).toBeUndefined();
    expect(r.tick).toBeDefined();
  });

  it('still accepts a normal one-pip spread', () => {
    const { authority } = makeAuthority(FRIDAY_OPEN);
    const r = ingestXauusd(authority, FRIDAY_OPEN, 4375.4, 4375.65);
    expect(r.rejection).toBeUndefined();
    expect(r.tick).toBeDefined();
  });
});
