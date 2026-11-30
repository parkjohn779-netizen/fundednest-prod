import { Schema, model, Document, Types } from 'mongoose';

export type TradeAction = 'open' | 'close' | 'partial_close' | 'modify' | 'cancel' | 'swap';

export interface ITrade extends Document {
  _id: Types.ObjectId;
  tradingAccountId: Types.ObjectId;
  userId: Types.ObjectId;
  positionId: Types.ObjectId;
  symbol: string;
  side: 'buy' | 'sell';
  action: TradeAction;
  lotSize: number;
  price: number;
  pnl: number;
  /** Commission charged by this specific trade event (open commission on 'open', close commission on 'close'/'partial_close') - not a running total, matches `pnl`'s per-event meaning. */
  commission: number;
  /** Overnight swap/rollover charge - only ever non-zero on a 'swap' action. */
  swap: number;
  balanceAfter: number;
  equityAfter: number;
  ip?: string;
  deviceFingerprint?: string;
  executionLatencyMs?: number;
  createdAt: Date;
}

const tradeSchema = new Schema<ITrade>(
  {
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    positionId: { type: Schema.Types.ObjectId, ref: 'Position', required: true, index: true },
    symbol: { type: String, required: true },
    side: { type: String, enum: ['buy', 'sell'], required: true },
    action: { type: String, enum: ['open', 'close', 'partial_close', 'modify', 'cancel', 'swap'], required: true },
    lotSize: { type: Number, required: true },
    price: { type: Number, required: true },
    pnl: { type: Number, default: 0 },
    commission: { type: Number, default: 0 },
    swap: { type: Number, default: 0 },
    balanceAfter: { type: Number, required: true },
    equityAfter: { type: Number, required: true },
    ip: { type: String },
    deviceFingerprint: { type: String },
    executionLatencyMs: { type: Number },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

tradeSchema.index({ tradingAccountId: 1, createdAt: -1 });

export const Trade = model<ITrade>('Trade', tradeSchema);
