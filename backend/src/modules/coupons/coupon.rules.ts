export interface CouponEligibility {
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  isActive: boolean;
  redemptionCount: number;
  maxRedemptions?: number;
  expiresAt?: Date;
}

export interface CouponCheckResult {
  valid: boolean;
  reason?: string;
}

export function checkCouponEligibility(coupon: CouponEligibility, now: Date = new Date()): CouponCheckResult {
  if (!coupon.isActive) return { valid: false, reason: 'This coupon is no longer active' };
  if (coupon.expiresAt && coupon.expiresAt.getTime() < now.getTime()) return { valid: false, reason: 'This coupon has expired' };
  if (coupon.maxRedemptions !== undefined && coupon.redemptionCount >= coupon.maxRedemptions) {
    return { valid: false, reason: 'This coupon has reached its redemption limit' };
  }
  return { valid: true };
}

/** Discount never exceeds the original amount - a coupon can make a purchase free, never negative. */
export function applyCouponDiscount(amount: number, discountType: 'percent' | 'fixed', discountValue: number): number {
  const discounted = discountType === 'percent' ? amount * (1 - discountValue / 100) : amount - discountValue;
  return Math.max(0, Number(discounted.toFixed(2)));
}
