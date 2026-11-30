import { describe, expect, it } from 'vitest';
import { applyCouponDiscount, checkCouponEligibility } from '../../src/modules/coupons/coupon.rules';

const baseCoupon = { code: 'SAVE10', discountType: 'percent' as const, discountValue: 10, isActive: true, redemptionCount: 0 };

describe('checkCouponEligibility', () => {
  it('rejects an inactive coupon', () => {
    expect(checkCouponEligibility({ ...baseCoupon, isActive: false }).valid).toBe(false);
  });

  it('rejects an expired coupon', () => {
    const result = checkCouponEligibility({ ...baseCoupon, expiresAt: new Date('2020-01-01') }, new Date('2026-01-01'));
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/expired/);
  });

  it('accepts a coupon expiring in the future', () => {
    const result = checkCouponEligibility({ ...baseCoupon, expiresAt: new Date('2027-01-01') }, new Date('2026-01-01'));
    expect(result.valid).toBe(true);
  });

  it('rejects a coupon that has hit its redemption limit', () => {
    const result = checkCouponEligibility({ ...baseCoupon, maxRedemptions: 5, redemptionCount: 5 });
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/redemption limit/);
  });

  it('accepts a coupon under its redemption limit', () => {
    const result = checkCouponEligibility({ ...baseCoupon, maxRedemptions: 5, redemptionCount: 4 });
    expect(result.valid).toBe(true);
  });

  it('accepts an unlimited coupon with no maxRedemptions set', () => {
    expect(checkCouponEligibility(baseCoupon).valid).toBe(true);
  });
});

describe('applyCouponDiscount', () => {
  it('applies a percent discount', () => {
    expect(applyCouponDiscount(2500, 'percent', 10)).toBe(2250);
  });

  it('applies a fixed discount', () => {
    expect(applyCouponDiscount(2500, 'fixed', 500)).toBe(2000);
  });

  it('never goes below zero even if the fixed discount exceeds the amount', () => {
    expect(applyCouponDiscount(500, 'fixed', 1000)).toBe(0);
  });

  it('a 100% discount makes the purchase free', () => {
    expect(applyCouponDiscount(2500, 'percent', 100)).toBe(0);
  });
});
