import { Schema, model, Document, Types } from 'mongoose';

export type PayoutStatus = 'requested' | 'under_review' | 'approved' | 'rejected' | 'paid';

export interface IPayout extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tradingAccountId: Types.ObjectId;
  requestedAmount: number;
  profitSplitPercent: number;
  traderShare: number;
  firmShare: number;
  equityAtRequest: number;
  status: PayoutStatus;
  payoutMethod?: string;
  payoutDestination?: string;
  reviewedBy?: Types.ObjectId;
  reviewNotes?: string;
  paidAt?: Date;
  rejectionReason?: string;
  /**
   * How this payout entered the system.
   *
   * `platform` - went through request -> review -> mark-paid in the app.
   * `historical_backfill` - money that was genuinely sent to a trader
   *   outside the app (before it existed, or by direct transfer) and is
   *   being recorded after the fact so it appears in the ledger, counts
   *   against the account's remaining withdrawable profit, and can earn a
   *   verifiable certificate. Kept as an explicit field rather than
   *   inferred, so a backfilled payout is never silently indistinguishable
   *   from one the platform itself processed.
   */
  origin: 'platform' | 'historical_backfill';
  /**
   * The real-world transaction reference (bank UTR, UPI ref, crypto txid).
   * Required for backfills: it is what makes the record evidence of a
   * payment that actually happened rather than an assertion that one did.
   */
  paymentReference?: string;
  /** True once this payout has been taken out of the account balance. Older paid payouts left it in, so available profit subtracts those instead. */
  balanceDebited?: boolean;
  /** The destination differs from the one on this trader's last paid payout, so reviewers should verify it. */
  destinationChanged?: boolean;
  /** Admin who recorded a historical payout. */
  recordedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const payoutSchema = new Schema<IPayout>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount', required: true },
    requestedAmount: { type: Number, required: true },
    balanceDebited: { type: Boolean },
    destinationChanged: { type: Boolean },
    profitSplitPercent: { type: Number, required: true },
    traderShare: { type: Number, required: true },
    firmShare: { type: Number, required: true },
    equityAtRequest: { type: Number, required: true },
    status: { type: String, enum: ['requested', 'under_review', 'approved', 'rejected', 'paid'], default: 'requested', index: true },
    payoutMethod: { type: String },
    payoutDestination: { type: String },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewNotes: { type: String },
    paidAt: { type: Date },
    rejectionReason: { type: String },
    origin: { type: String, enum: ['platform', 'historical_backfill'], default: 'platform', index: true },
    paymentReference: { type: String, trim: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// Idempotency for backfills: the same real-world transaction must not be
// recordable twice. Sparse+partial so it only constrains backfilled rows -
// platform payouts have no paymentReference and must not collide on null.
payoutSchema.index(
  { paymentReference: 1 },
  { unique: true, partialFilterExpression: { origin: 'historical_backfill', paymentReference: { $type: 'string' } } },
);

// At most one open (non-terminal) payout request per account at a time -
// without this, two concurrent requests can each pass the availableProfit
// check independently and both get approved, paying out more than the
// account's actual profit.
payoutSchema.index(
  { tradingAccountId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['requested', 'under_review', 'approved'] } } },
);

// Every list view (a user's own payouts, the admin list, optionally
// filtered by status) sorts by createdAt - without this, that sort has
// nothing to use and falls back to a full collection scan as it grows.
payoutSchema.index({ userId: 1, createdAt: -1 });
payoutSchema.index({ status: 1, createdAt: -1 });

export const Payout = model<IPayout>('Payout', payoutSchema);
