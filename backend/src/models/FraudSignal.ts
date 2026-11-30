import { Schema, model, Document, Types } from 'mongoose';

export type FraudSignalType =
  | 'vpn_proxy_tor'
  | 'multi_account_same_ip'
  | 'multi_account_same_device'
  | 'copy_trading'
  | 'identical_trade_pattern'
  | 'abnormal_frequency'
  | 'latency_abuse'
  | 'tick_manipulation'
  | 'impossible_travel';

export interface IFraudSignal extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tradingAccountId?: Types.ObjectId;
  type: FraudSignalType;
  weight: number;
  evidence: Record<string, unknown>;
  reviewed: boolean;
  reviewedBy?: Types.ObjectId;
  reviewOutcome?: 'confirmed' | 'dismissed';
  createdAt: Date;
}

const fraudSignalSchema = new Schema<IFraudSignal>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount' },
    type: {
      type: String,
      enum: [
        'vpn_proxy_tor',
        'multi_account_same_ip',
        'multi_account_same_device',
        'copy_trading',
        'identical_trade_pattern',
        'abnormal_frequency',
        'latency_abuse',
        'tick_manipulation',
        'impossible_travel',
      ],
      required: true,
      index: true,
    },
    weight: { type: Number, required: true },
    evidence: { type: Schema.Types.Mixed, default: {} },
    reviewed: { type: Boolean, default: false, index: true },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewOutcome: { type: String, enum: ['confirmed', 'dismissed'] },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const FraudSignal = model<IFraudSignal>('FraudSignal', fraudSignalSchema);
