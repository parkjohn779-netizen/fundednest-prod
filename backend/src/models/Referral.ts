import { Schema, model, Document, Types } from 'mongoose';

export type ReferralStatus = 'pending' | 'qualified' | 'paid';

export interface IReferral extends Document {
  referrerId: Types.ObjectId;
  referredUserId: Types.ObjectId;
  status: ReferralStatus;
  rewardAmount: number;
  qualifiedAt?: Date;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const referralSchema = new Schema<IReferral>(
  {
    referrerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    referredUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    status: { type: String, enum: ['pending', 'qualified', 'paid'], default: 'pending', index: true },
    rewardAmount: { type: Number, required: true },
    qualifiedAt: { type: Date },
    paidAt: { type: Date },
  },
  { timestamps: true },
);

// The admin list sorts by createdAt across the whole collection - without
// this it falls back to a collection scan as referrals accumulate.
referralSchema.index({ createdAt: -1 });

export const Referral = model<IReferral>('Referral', referralSchema);
