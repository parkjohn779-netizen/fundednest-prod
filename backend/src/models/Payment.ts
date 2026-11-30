import { Schema, model, Document, Types } from 'mongoose';

export type PaymentProvider = 'stripe' | 'razorpay';
export type PaymentStatus = 'pending' | 'processing' | 'succeeded' | 'failed' | 'refunded' | 'partially_refunded';
export type PaymentPurpose = 'challenge_purchase' | 'reset_purchase' | 'loss_protection' | 'fast_track' | 'upgrade';

export interface IPayment extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  provider: PaymentProvider;
  providerSessionId?: string;
  providerPaymentIntentId?: string;
  providerCustomerId?: string;
  idempotencyKey: string;
  purpose: PaymentPurpose;
  challengePlanId?: Types.ObjectId;
  tradingAccountId?: Types.ObjectId;
  amount: number;
  currency: string;
  status: PaymentStatus;
  invoiceNumber: string;
  refundedAmount: number;
  metadata: Record<string, unknown>;
  webhookEventIds: string[];
  failureReason?: string;
  /** Absent on payments from before this existed. 'pending' means money was taken and fulfilment has not finished yet - see PaymentsService.retryStuckProvisioning. */
  provisioningState?: 'pending' | 'done';
  provisioningAttempts?: number;
  disputedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    provider: { type: String, enum: ['stripe', 'razorpay'], required: true },
    providerSessionId: { type: String, index: true },
    providerPaymentIntentId: { type: String, index: true },
    providerCustomerId: { type: String },
    idempotencyKey: { type: String, required: true, unique: true },
    purpose: {
      type: String,
      enum: ['challenge_purchase', 'reset_purchase', 'loss_protection', 'fast_track', 'upgrade'],
      required: true,
    },
    challengePlanId: { type: Schema.Types.ObjectId, ref: 'ChallengePlan' },
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount' },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'USD' },
    status: { type: String, enum: ['pending', 'processing', 'succeeded', 'failed', 'refunded', 'partially_refunded'], default: 'pending', index: true },
    invoiceNumber: { type: String, required: true, unique: true },
    refundedAmount: { type: Number, default: 0 },
    metadata: { type: Schema.Types.Mixed, default: {} },
    webhookEventIds: [{ type: String }],
    failureReason: { type: String },
    provisioningState: { type: String, enum: ['pending', 'done'] },
    provisioningAttempts: { type: Number, default: 0 },
    disputedAt: { type: Date },
  },
  { timestamps: true },
);

paymentSchema.index({ createdAt: -1 });
paymentSchema.index({ provisioningState: 1, updatedAt: 1 }, { partialFilterExpression: { provisioningState: 'pending' } });

export const Payment = model<IPayment>('Payment', paymentSchema);
