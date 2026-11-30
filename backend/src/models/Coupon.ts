import { Schema, model, Document } from 'mongoose';

export type CouponDiscountType = 'percent' | 'fixed';

export interface ICoupon extends Document {
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  maxRedemptions?: number;
  /** Absent means 1. Set a higher number for a code one trader may reuse. */
  maxRedemptionsPerUser?: number;
  redemptionCount: number;
  expiresAt?: Date;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const couponSchema = new Schema<ICoupon>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    discountType: { type: String, enum: ['percent', 'fixed'], required: true },
    discountValue: { type: Number, required: true, min: 0 },
    maxRedemptions: { type: Number },
    maxRedemptionsPerUser: { type: Number, min: 1 },
    redemptionCount: { type: Number, default: 0 },
    expiresAt: { type: Date },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const Coupon = model<ICoupon>('Coupon', couponSchema);
