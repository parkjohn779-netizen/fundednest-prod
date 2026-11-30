import { Schema, model, Document, Types } from 'mongoose';

export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit' | 'stop';
export type PositionStatus = 'pending' | 'open' | 'closed' | 'cancelled';

export interface IPosition extends Document {
  _id: Types.ObjectId;
  tradingAccountId: Types.ObjectId;
  userId: Types.ObjectId;
  symbol: string;
  side: OrderSide;
  orderType: OrderType;
  status: PositionStatus;
  lotSize: number;
  requestedPrice?: number;
  openPrice?: number;
  closePrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  /** Distance in pips maintained between the current favorable price and stopLoss - stopLoss trails price but only ever moves in the trader's favor, never back. */
  trailingStopPips?: number;
  swap: number;
  commission: number;
  pnl: number;
  openedAt?: Date;
  closedAt?: Date;
  /** Set between closing a position and crediting its balance - see closePositionCore.ts. */
  settlementPending?: boolean;
  closeReason?: 'manual' | 'sl' | 'tp' | 'margin_call' | 'admin' | 'account_breach' | 'weekend_close';
  /** Client-generated dedup key for placeOrder - a double-click or network retry sending the same key returns the original position instead of opening a second one. Not set on positions created any other way (fills, admin actions), which is fine since the uniqueness only needs to hold within the set that has it. */
  clientOrderId?: string;
  /** Optional, trader-chosen "Good Till" expiry for a pending limit/stop order - matches real platforms' GTC-with-optional-expiry convention rather than force-cancelling every pending order after a fixed time, which would silently override a trader's actual intent to leave one open indefinitely. Swept by jobs/pendingOrderExpiry.job.ts. */
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const positionSchema = new Schema<IPosition>(
  {
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    symbol: { type: String, required: true, index: true },
    side: { type: String, enum: ['buy', 'sell'], required: true },
    orderType: { type: String, enum: ['market', 'limit', 'stop'], required: true },
    status: { type: String, enum: ['pending', 'open', 'closed', 'cancelled'], default: 'pending', index: true },
    lotSize: { type: Number, required: true },
    requestedPrice: { type: Number },
    openPrice: { type: Number },
    closePrice: { type: Number },
    stopLoss: { type: Number },
    takeProfit: { type: Number },
    trailingStopPips: { type: Number },
    swap: { type: Number, default: 0 },
    commission: { type: Number, default: 0 },
    pnl: { type: Number, default: 0 },
    openedAt: { type: Date },
    closedAt: { type: Date },
    settlementPending: { type: Boolean },
    closeReason: { type: String, enum: ['manual', 'sl', 'tp', 'margin_call', 'admin', 'account_breach', 'weekend_close'] },
    clientOrderId: { type: String },
    expiresAt: { type: Date },
  },
  { timestamps: true },
);

positionSchema.index({ tradingAccountId: 1, status: 1 });
// partialFilterExpression, not sparse: for a COMPOUND index, `sparse` only
// excludes a document when *every* indexed field is missing - since
// tradingAccountId is always present, sparse alone never actually excludes
// anything here, so every position missing clientOrderId (fills, admin
// actions - most of them) still gets indexed with the same "missing" key
// value and collides with every other one for the same account. A partial
// index keyed on "clientOrderId actually exists" is what correctly limits
// uniqueness to only the positions that opted into idempotency.
positionSchema.index({ tradingAccountId: 1, clientOrderId: 1 }, { unique: true, partialFilterExpression: { clientOrderId: { $exists: true } } });
// positionMonitor.ts queries {symbol, status} on every quote tick, for every
// symbol - a single-field index on either alone forces an in-memory filter
// on whichever one Mongo doesn't use, which only gets worse as position
// count grows.
positionSchema.index({ symbol: 1, status: 1 });
// partialFilterExpression, not sparse - same reasoning as the clientOrderId
// index above: `status` is always present, so on this compound index
// `sparse` would never actually exclude anything (it only excludes a
// document when every indexed field is missing). Only pending orders with
// a trader-chosen expiry need to be in this index at all - the expiry
// sweep job only ever queries for those - so a partial filter keeps the
// index to just that subset instead of silently indexing every position.
positionSchema.index({ status: 1, expiresAt: 1 }, { partialFilterExpression: { expiresAt: { $exists: true } } });

export const Position = model<IPosition>('Position', positionSchema);
