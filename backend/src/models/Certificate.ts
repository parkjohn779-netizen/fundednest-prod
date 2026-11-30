import { Schema, model, Document, Types } from 'mongoose';

export interface ICertificate extends Document {
  _id: Types.ObjectId;
  certId: string;
  accountId: Types.ObjectId;
  userId: Types.ObjectId;
  traderDisplayName: string;
  accountSize: number;
  challengeType: string;
  profitSplit: number;
  issuedAt: Date;
  revoked: boolean;
  createdAt: Date;
}

const certificateSchema = new Schema<ICertificate>(
  {
    certId: { type: String, required: true, unique: true, index: true },
    // Unique - enforces exactly one certificate per account even if the
    // issuing code were ever accidentally called twice (see
    // certificate.service.ts's issueCertificateOnce upsert).
    accountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount', required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // Precomputed at issuance ("First L.") rather than re-derived from the
    // live user record on every verification lookup - the public verify
    // route has no auth, so it must never need to join into User/PII at
    // request time, and a trader's cert shouldn't change if they rename
    // themselves in their profile later.
    traderDisplayName: { type: String, required: true },
    accountSize: { type: Number, required: true },
    challengeType: { type: String, required: true },
    profitSplit: { type: Number, required: true },
    issuedAt: { type: Date, required: true },
    revoked: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const Certificate = model<ICertificate>('Certificate', certificateSchema);
