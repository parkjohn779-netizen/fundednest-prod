import { Schema, model, Document, Types } from 'mongoose';

export interface IEquitySnapshot extends Document {
  _id: Types.ObjectId;
  tradingAccountId: Types.ObjectId;
  balance: number;
  equity: number;
  floatingPnl: number;
  marginUsed: number;
  freeMargin: number;
  dayKey: string;
  createdAt: Date;
}

const equitySnapshotSchema = new Schema<IEquitySnapshot>(
  {
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount', required: true, index: true },
    balance: { type: Number, required: true },
    equity: { type: Number, required: true },
    floatingPnl: { type: Number, default: 0 },
    marginUsed: { type: Number, default: 0 },
    freeMargin: { type: Number, default: 0 },
    dayKey: { type: String, required: true, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

equitySnapshotSchema.index({ tradingAccountId: 1, createdAt: -1 });

export const EquitySnapshot = model<IEquitySnapshot>('EquitySnapshot', equitySnapshotSchema);
