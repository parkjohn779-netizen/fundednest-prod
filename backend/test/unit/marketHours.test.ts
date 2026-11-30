import { describe, expect, it } from 'vitest';
import { isMarketOpenForCategory } from '../../src/modules/market-data/marketHours';

describe('isMarketOpenForCategory', () => {
  it('crypto is always open, including on a Saturday', () => {
    expect(isMarketOpenForCategory('crypto', new Date('2026-07-25T12:00:00Z'))).toBe(true);
  });

  it('forex/metal are closed all day Saturday', () => {
    expect(isMarketOpenForCategory('forex', new Date('2026-07-25T00:00:00Z'))).toBe(false);
    expect(isMarketOpenForCategory('metal', new Date('2026-07-25T23:59:00Z'))).toBe(false);
  });

  it('forex/metal are closed Sunday before the 22:00 UTC open', () => {
    expect(isMarketOpenForCategory('forex', new Date('2026-07-26T21:59:00Z'))).toBe(false);
  });

  it('forex/metal reopen at 22:00 UTC Sunday', () => {
    expect(isMarketOpenForCategory('metal', new Date('2026-07-26T22:00:00Z'))).toBe(true);
  });

  it('forex/metal are open Friday before the 21:00 UTC close', () => {
    expect(isMarketOpenForCategory('forex', new Date('2026-07-24T20:59:00Z'))).toBe(true);
  });

  it('forex/metal close at 21:00 UTC Friday', () => {
    expect(isMarketOpenForCategory('metal', new Date('2026-07-24T21:00:00Z'))).toBe(false);
  });

  it('forex/metal are open on an ordinary weekday', () => {
    expect(isMarketOpenForCategory('forex', new Date('2026-07-22T12:00:00Z'))).toBe(true);
  });
});
