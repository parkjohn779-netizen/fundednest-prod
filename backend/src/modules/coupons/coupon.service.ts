import { Coupon } from '../../models/Coupon';
import { Payment } from '../../models/Payment';
import { AppError } from '../../common/errors/AppError';
import { checkCouponEligibility, applyCouponDiscount } from './coupon.rules';

export const CouponService = {
  /**
   * Validates a code and returns the discounted amount - does not consume a
   * redemption (that happens on successful payment). Also returns the raw
   * discountType/discountValue: a caller previewing this before the real
   * purchase amount is known (e.g. a coupon field shown across several
   * differently-priced add-ons) can only show something accurate for a
   * `fixed` coupon from these directly - a percentage derived from
   * `discountedAmount / amount` here is only ever correct for the specific
   * probe `amount` passed in, which is exactly the bug this replaces: a
   * $500-off coupon shown against a $1000 probe reads "50% off" regardless
   * of whether the trader ends up buying a $15 or a $2,500 item.
   */
  async previewDiscount(code: string, amount: number) {
    const coupon = await Coupon.findOne({ code: code.trim().toUpperCase() });
    if (!coupon) throw AppError.badRequest('Invalid coupon code');

    const eligibility = checkCouponEligibility(coupon);
    if (!eligibility.valid) throw AppError.badRequest(eligibility.reason ?? 'Coupon is not valid');

    const discountedAmount = applyCouponDiscount(amount, coupon.discountType, coupon.discountValue);
    return {
      couponId: String(coupon._id),
      code: coupon.code,
      discountedAmount,
      originalAmount: amount,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
    };
  },

  /** Per-trader cap, counted from completed payments so an abandoned checkout never uses up a trader's redemption. */
  async assertUserMayRedeem(couponId: string, userId: string) {
    const coupon = await Coupon.findById(couponId).select('maxRedemptionsPerUser');
    const limit = coupon?.maxRedemptionsPerUser ?? 1;
    const used = await Payment.countDocuments({
      userId,
      'metadata.couponId': couponId,
      status: { $in: ['succeeded', 'partially_refunded', 'refunded'] },
    });
    if (used >= limit) throw AppError.badRequest('You have already used this coupon');
  },

  /**
   * Atomically claims one redemption, returning false (and leaving
   * redemptionCount untouched) if the coupon has already hit
   * maxRedemptions. previewDiscount's own eligibility check runs well
   * before this - at checkout-session creation, not at payment success -
   * so it can't serialize concurrent redemptions on its own: N simultaneous
   * requests can all read redemptionCount < maxRedemptions and all pass
   * that check before any of them actually redeems. Only this atomic
   * findOneAndUpdate (the redemptionCount/maxRedemptions comparison
   * happens server-side, inside the single update operation) can be the
   * real gate - the caller must check the return value and must not
   * grant the discount's effect (the zero-amount checkout path grants an
   * entire free trading account) if it's false.
   */
  async redeem(couponId: string): Promise<boolean> {
    const updated = await Coupon.findOneAndUpdate(
      {
        _id: couponId,
        $or: [{ maxRedemptions: { $exists: false } }, { $expr: { $lt: ['$redemptionCount', '$maxRedemptions'] } }],
      },
      { $inc: { redemptionCount: 1 } },
      { new: true },
    );
    return Boolean(updated);
  },

  async create(input: { code: string; discountType: 'percent' | 'fixed'; discountValue: number; maxRedemptions?: number; expiresAt?: Date }) {
    const existing = await Coupon.findOne({ code: input.code.trim().toUpperCase() });
    if (existing) throw AppError.badRequest('A coupon with this code already exists');
    return Coupon.create({ ...input, code: input.code.trim().toUpperCase() });
  },

  async list() {
    return Coupon.find().sort({ createdAt: -1 });
  },

  async setActive(id: string, isActive: boolean) {
    const coupon = await Coupon.findByIdAndUpdate(id, { isActive }, { new: true });
    if (!coupon) throw AppError.notFound('Coupon not found');
    return coupon;
  },
};
