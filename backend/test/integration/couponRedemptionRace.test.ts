import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { Coupon } from '../../src/models/Coupon';
import { CouponService } from '../../src/modules/coupons/coupon.service';

beforeAll(async () => {
  await startTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

afterEach(async () => {
  await clearTestDb();
});

describe('CouponService.redeem concurrency', () => {
  it('lets exactly maxRedemptions concurrent redemptions through, not one per concurrent caller', async () => {
    const coupon = await Coupon.create({ code: 'RACE1', discountType: 'percent', discountValue: 100, maxRedemptions: 1 });

    // 10 requests race for a single-use coupon - previously a bare $inc let
    // every one of them succeed regardless of the limit, since previewDiscount's
    // eligibility check (redemptionCount < maxRedemptions) runs well before
    // any of them actually redeems.
    const results = await Promise.all(Array.from({ length: 10 }, () => CouponService.redeem(String(coupon._id))));

    expect(results.filter(Boolean)).toHaveLength(1);

    const updated = await Coupon.findById(coupon._id);
    expect(updated?.redemptionCount).toBe(1);
  });

  it('allows exactly N successful redemptions for an N-use coupon under concurrency', async () => {
    const coupon = await Coupon.create({ code: 'RACE5', discountType: 'fixed', discountValue: 10, maxRedemptions: 5 });

    const results = await Promise.all(Array.from({ length: 12 }, () => CouponService.redeem(String(coupon._id))));

    expect(results.filter(Boolean)).toHaveLength(5);
    const updated = await Coupon.findById(coupon._id);
    expect(updated?.redemptionCount).toBe(5);
  });

  it('never blocks redemption for a coupon with no maxRedemptions (unlimited)', async () => {
    const coupon = await Coupon.create({ code: 'UNLIMITED', discountType: 'percent', discountValue: 10 });

    const results = await Promise.all(Array.from({ length: 20 }, () => CouponService.redeem(String(coupon._id))));

    expect(results.every(Boolean)).toBe(true);
    const updated = await Coupon.findById(coupon._id);
    expect(updated?.redemptionCount).toBe(20);
  });
});
