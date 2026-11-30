import { Schema, model, Document, Types } from 'mongoose';

/**
 * A named, publicly-verifiable record of one specific real payout -
 * distinct from Payout (the internal request/review/paid workflow) and from
 * Certificate (auto-issued the moment an account goes funded, identity
 * masked to "First L."). This is the showcase/proof-of-payment counterpart:
 * issued for a completed payout, full name, meant to be shared and scanned.
 */
export interface IPayoutCertificate extends Document {
  certId: string;
  // Optional - the curated marketing/seed showcase certificates (see
  // seed/payoutCertificates.seed.ts) have no underlying real Payout to link
  // to, only certificates issued from a real payout.markPaid() call do.
  payoutId?: Types.ObjectId;
  userId?: Types.ObjectId;
  tradingAccountId?: Types.ObjectId;
  traderName: string;
  country: string;
  accountSize: number;
  payoutAmount: number;
  currency: string;
  payoutDate: Date;
  profitSplit: number;
  paymentMethod: string;
  status: 'paid';
  // Gates the public marketing "wall of proof" feed (listPublicPayoutCertificates).
  //
  // Defaults FALSE. A trader getting emailed their own certificate never
  // implies consent to have their real name, country, and payout amount
  // published on the public site - that needs a separate, explicit opt-in,
  // recorded in the three fields below. (This previously defaulted true to
  // keep the curated seed showcase visible; those seed certificates are gone
  // and are now structurally unsurfaceable via the payoutId gate, so the
  // default was a trap that would auto-publish the next real trader's name.)
  publiclyListed: boolean;
  /** When an admin published this to the public showcase. */
  listedAt?: Date | null;
  /** Which admin published it - publishing someone's name is an accountable act. */
  listedBy?: Types.ObjectId | null;
  /**
   * How the trader's consent to be named publicly was obtained (support
   * ticket id, signed form reference, email thread). Required to publish:
   * without it there is no answer to "who said we could use this person's
   * name", which is the whole reason the opt-in exists.
   */
  consentReference?: string | null;
  createdAt: Date;
}

const payoutCertificateSchema = new Schema<IPayoutCertificate>(
  {
    certId: { type: String, required: true, unique: true, index: true },
    payoutId: { type: Schema.Types.ObjectId, ref: 'Payout', unique: true, sparse: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User' },
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount' },
    traderName: { type: String, required: true },
    country: { type: String, required: true },
    accountSize: { type: Number, required: true },
    payoutAmount: { type: Number, required: true },
    currency: { type: String, required: true, default: 'USD' },
    payoutDate: { type: Date, required: true },
    profitSplit: { type: Number, required: true },
    paymentMethod: { type: String, required: true },
    // Only 'paid' exists today - kept as an enum (not a plain boolean) so a
    // future pending/revoked state doesn't need a schema migration.
    status: { type: String, enum: ['paid'], required: true, default: 'paid' },
    publiclyListed: { type: Boolean, default: false },
    listedAt: { type: Date, default: null },
    listedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    consentReference: { type: String, default: null, trim: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const PayoutCertificate = model<IPayoutCertificate>('PayoutCertificate', payoutCertificateSchema);
