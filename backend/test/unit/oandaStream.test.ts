import { describe, expect, it } from 'vitest';
import { parseOandaStreamLine } from '../../src/modules/market-data/oandaProvider';

describe('parseOandaStreamLine', () => {
  it('parses a PRICE object into a Quote with arrival timestamp', () => {
    const line = JSON.stringify({
      type: 'PRICE',
      instrument: 'XAU_USD',
      time: '2026-08-13T12:00:00.000000000Z',
      bids: [{ price: '4391.81' }],
      asks: [{ price: '4392.06' }],
    });

    const quote = parseOandaStreamLine(line, 1_755_000_000_000);

    expect(quote).toEqual({ symbol: 'XAUUSD', bid: 4391.81, ask: 4392.06, timestamp: 1_755_000_000_000 });
  });

  it('returns null for heartbeats', () => {
    expect(parseOandaStreamLine(JSON.stringify({ type: 'HEARTBEAT', time: '2026-08-13T12:00:00Z' }))).toBeNull();
  });

  it('returns null for malformed JSON instead of throwing mid-stream', () => {
    expect(parseOandaStreamLine('{"type":"PRICE","instrument":')).toBeNull();
  });

  it('returns null for a halted instrument with empty bids/asks - never a NaN quote', () => {
    const line = JSON.stringify({ type: 'PRICE', instrument: 'EUR_USD', bids: [], asks: [] });
    expect(parseOandaStreamLine(line)).toBeNull();
  });

  it('converts OANDA instrument naming to platform symbols', () => {
    const line = JSON.stringify({ type: 'PRICE', instrument: 'EUR_USD', bids: [{ price: '1.14' }], asks: [{ price: '1.1402' }] });
    expect(parseOandaStreamLine(line)?.symbol).toBe('EURUSD');
  });
});
