import { describe, expect, it } from 'vitest';
import { resolveMockFallback } from '../../src/config/env';

/**
 * The mock feed must not stand in for a dead provider in production unless
 * someone asked for it in writing.
 *
 * It used to default to on everywhere, with a comment saying to turn it off
 * wherever real money is at stake — which makes the safe configuration the
 * one you have to remember, and the dangerous one what you get by
 * forgetting. With real payouts riding on these fills, a silent fallback to
 * invented prices is the worst available failure mode: it does not look
 * like an outage, it looks like trading.
 *
 * Tested through the pure resolver rather than by booting env.ts under a
 * given NODE_ENV, because the test runner pins NODE_ENV for the whole
 * process and production boots are additionally gated on real secrets.
 */
describe('resolveMockFallback', () => {
  it('is off by default in production', () => {
    expect(resolveMockFallback('production', undefined)).toBe(false);
  });

  it('is on by default outside production, so dev needs no configuration', () => {
    expect(resolveMockFallback('development', undefined)).toBe(true);
    expect(resolveMockFallback('test', undefined)).toBe(true);
  });

  it('can still be switched on explicitly in production', () => {
    expect(resolveMockFallback('production', 'true')).toBe(true);
  });

  it('can be switched off explicitly outside production', () => {
    expect(resolveMockFallback('development', 'false')).toBe(false);
  });

  it('treats any value other than "false" as on, matching the previous parser', () => {
    expect(resolveMockFallback('development', 'yes')).toBe(true);
    expect(resolveMockFallback('production', '1')).toBe(true);
  });

  it('treats an empty value as explicit, not absent', () => {
    // An env var set to nothing (`MARKET_DATA_ALLOW_MOCK_FALLBACK=`) arrives
    // as '' rather than undefined. It is not "false", so it enables the
    // fallback — including in production, where absence would have
    // disabled it. Worth pinning: the two look identical in a .env file.
    expect(resolveMockFallback('production', '')).toBe(true);
  });
});
