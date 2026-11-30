import { describe, expect, it } from 'vitest';
import { checkConsistencyRule } from '../../src/modules/rule-engine/consistency.rules';

const day = (dayKey: string, profit: number) => ({ dayKey, profit });

describe('consistency rule assessability', () => {
  // Traders reported a consistency error on their very first trade. With one
  // profitable day the best day IS the total, so its share is 100% and any
  // limit below 100 fires regardless of how they traded.
  it('does not fire on a single profitable day', () => {
    const r = checkConsistencyRule([day('2026-08-17', 500)], 10);
    expect(r.violated).toBe(false);
    expect(r.notYetAssessable).toBe(true);
    expect(r.daysNeededForCompliance).toBe(10);
  });

  it('does not fire while compliance remains arithmetically impossible', () => {
    // A 10% rule needs 10 profitable days before any distribution can comply.
    for (let days = 1; days <= 9; days++) {
      const profits = Array.from({ length: days }, (_, i) => day(`2026-08-${10 + i}`, 100));
      const r = checkConsistencyRule(profits, 10);
      expect(r.violated, `fired with ${days} profitable day(s)`).toBe(false);
      expect(r.notYetAssessable).toBe(true);
    }
  });

  it('starts assessing once enough profitable days exist', () => {
    // Ten evenly profitable days: exactly 10% each, which meets a 10% limit.
    const even = Array.from({ length: 10 }, (_, i) => day(`2026-08-${10 + i}`, 100));
    const r = checkConsistencyRule(even, 10);
    expect(r.notYetAssessable).toBeUndefined();
    expect(r.violated).toBe(false);
    expect(r.bestDayShare).toBeCloseTo(10, 5);
  });

  it('still catches a genuinely lopsided distribution', () => {
    // Ten days, but one carries most of the profit.
    const lopsided = [day('2026-08-10', 5_000), ...Array.from({ length: 9 }, (_, i) => day(`2026-08-${11 + i}`, 100))];
    const r = checkConsistencyRule(lopsided, 10);
    expect(r.notYetAssessable).toBeUndefined();
    expect(r.violated).toBe(true);
    expect(r.bestDayShare).toBeGreaterThan(10);
    expect(r.bestDay?.profit).toBe(5_000);
  });

  it('a 50% rule becomes assessable after two profitable days', () => {
    expect(checkConsistencyRule([day('a', 100)], 50).violated).toBe(false);
    const two = checkConsistencyRule([day('a', 100), day('b', 100)], 50);
    expect(two.notYetAssessable).toBeUndefined();
    expect(two.violated).toBe(false);
    // Genuinely lopsided across two days does still fire.
    expect(checkConsistencyRule([day('a', 900), day('b', 100)], 50).violated).toBe(true);
  });

  it('losing days neither count nor rescue a lopsided book', () => {
    const r = checkConsistencyRule([day('a', 5_000), day('b', -4_000), ...Array.from({ length: 9 }, (_, i) => day(`d${i}`, 100))], 10);
    expect(r.violated).toBe(true);
  });

  it('no-consistency-rule plans are unaffected', () => {
    const r = checkConsistencyRule([day('a', 500)], 100);
    expect(r.violated).toBe(false);
  });
});
