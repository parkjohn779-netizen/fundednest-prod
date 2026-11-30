import { Schema, model, Document, Types } from 'mongoose';

export type ViolationType =
  | 'daily_loss_breach'
  | 'total_loss_breach'
  | 'consistency_rule'
  | 'lot_size_consistency'
  | 'news_trading'
  | 'weekend_holding'
  | 'min_trading_days_not_met'
  | 'ea_abuse'
  | 'latency_abuse'
  | 'tick_manipulation'
  | 'arbitrage';

export type ViolationSeverity = 'warning' | 'breach';

export interface IRuleViolation extends Document {
  _id: Types.ObjectId;
  tradingAccountId: Types.ObjectId;
  userId: Types.ObjectId;
  type: ViolationType;
  severity: ViolationSeverity;
  details: Record<string, unknown>;
  triggeredAt: Date;
  resolvedByAdmin?: Types.ObjectId;
  createdAt: Date;
}

const ruleViolationSchema = new Schema<IRuleViolation>(
  {
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: [
        'daily_loss_breach',
        'total_loss_breach',
        'consistency_rule',
        'lot_size_consistency',
        'news_trading',
        'weekend_holding',
        'min_trading_days_not_met',
        'ea_abuse',
        'latency_abuse',
        'tick_manipulation',
        'arbitrage',
      ],
      required: true,
      index: true,
    },
    severity: { type: String, enum: ['warning', 'breach'], required: true },
    details: { type: Schema.Types.Mixed, default: {} },
    triggeredAt: { type: Date, required: true },
    resolvedByAdmin: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const RuleViolation = model<IRuleViolation>('RuleViolation', ruleViolationSchema);
