import { z } from 'zod';

export const createCheckoutSchema = z.object({
  body: z.discriminatedUnion('purpose', [
    z.object({
      purpose: z.literal('challenge_purchase'),
      challengePlanId: z.string().min(1),
      couponCode: z.string().optional(),
      phone: z.string().min(1).optional(),
    }),
    z.object({ purpose: z.literal('reset_purchase'), tradingAccountId: z.string().min(1), couponCode: z.string().optional(), phone: z.string().min(1).optional() }),
    z.object({ purpose: z.literal('loss_protection'), tradingAccountId: z.string().min(1), couponCode: z.string().optional(), phone: z.string().min(1).optional() }),
    z.object({ purpose: z.literal('fast_track'), tradingAccountId: z.string().min(1), couponCode: z.string().optional(), phone: z.string().min(1).optional() }),
  ]),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const validateCouponSchema = z.object({
  body: z.object({ code: z.string().min(1).max(30), amount: z.number().positive().finite().max(1_000_000) }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const createCouponSchema = z.object({
  body: z
    .object({
      code: z.string().min(2).max(30),
      discountType: z.enum(['percent', 'fixed']),
      discountValue: z.number().positive().finite(),
      maxRedemptions: z.number().int().positive().optional(),
      expiresAt: z.string().datetime().optional(),
    })
    // A percent discount above 100 makes no sense (and isn't caught by the
    // application-level clamp, which only ever floors the *resulting* price
    // at 0 - it happily stores and would apply a 500%-off coupon as if it
    // were valid data). Only percent-type coupons get this ceiling; a fixed
    // discount can legitimately exceed any single purchase's price (the
    // service floors the result at 0 either way).
    .refine((data) => data.discountType !== 'percent' || data.discountValue <= 100, {
      message: 'discountValue must be at most 100 for a percent-type coupon',
      path: ['discountValue'],
    }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const setCouponActiveSchema = z.object({
  body: z.object({ isActive: z.boolean() }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const refundSchema = z.object({
  body: z.object({ amount: z.number().positive().optional(), reason: z.string().optional() }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const verifyRazorpayPaymentSchema = z.object({
  body: z.object({
    razorpay_order_id: z.string().min(1),
    razorpay_payment_id: z.string().min(1),
    razorpay_signature: z.string().min(1),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});
