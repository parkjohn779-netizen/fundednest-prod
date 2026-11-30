import { Schema, model, Document, Types } from 'mongoose';

/**
 * Issued for an intermediate evaluation-phase pass (e.g. phase_1 -> phase_2
 * on a two_step account) - distinct from Certificate, which is issued once
 * for the final transition to a funded account. An account can earn more
 * than one of these over its lifetime (one per phase it clears), unlike
 * Certificate's one-per-account limit.
 */
export interface IPhaseClearanceCertificate extends Document {
  _id: Types.ObjectId;
  certId: string;
  accountId: Types.ObjectId;
  userId: Types.ObjectId;
  traderDisplayName: string;
  phaseLabel: string;
  accountSize: number;
  profitTargetPercent: number;
  dailyLossPercent: number;
  clearedAt: Date;
  createdAt: Date;
}

const phaseClearanceCertificateSchema = new Schema<IPhaseClearanceCertificate>(
  {
    certId: { type: String, required: true, unique: true, index: true },
    accountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    traderDisplayName: { type: String, required: true },
    phaseLabel: { type: String, required: true },
    accountSize: { type: Number, required: true },
    profitTargetPercent: { type: Number, required: true },
    dailyLossPercent: { type: Number, required: true },
    clearedAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// One certificate per phase an account actually clears - not one per
// account, since an account can clear multiple phases over its lifetime.
phaseClearanceCertificateSchema.index({ accountId: 1, phaseLabel: 1 }, { unique: true });

export const PhaseClearanceCertificate = model<IPhaseClearanceCertificate>('PhaseClearanceCertificate', phaseClearanceCertificateSchema);
