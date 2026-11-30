import { Schema, model, Document, Types } from 'mongoose';

/**
 * Append-only record of every per-account rule change made after
 * provisioning. The account's embedded `ruleSet` remains the effective
 * source of truth the engines read (unchanged hot path), while this
 * collection is the immutable HISTORY of how it got that way - who changed
 * what, from what, to what, and why.
 *
 * Never updated or deleted: correcting a mistaken override means applying
 * another override back to the intended value, so the trail always shows
 * both actions.
 */
export interface IAccountRuleOverride extends Document {
  _id: Types.ObjectId;
  tradingAccountId: Types.ObjectId;
  /** Dot-free key within IRuleSet, e.g. 'maxLotSize' or 'minimumHoldingSeconds'. */
  rule: string;
  /** Value before this change - null when the field was previously unset (legacy-exempt). */
  oldValue: unknown;
  newValue: unknown;
  reason: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
}

const accountRuleOverrideSchema = new Schema<IAccountRuleOverride>(
  {
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount', required: true, index: true },
    rule: { type: String, required: true },
    oldValue: { type: Schema.Types.Mixed },
    newValue: { type: Schema.Types.Mixed },
    reason: { type: String, required: true, maxlength: 1000 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

accountRuleOverrideSchema.index({ tradingAccountId: 1, createdAt: -1 });

export const AccountRuleOverride = model<IAccountRuleOverride>('AccountRuleOverride', accountRuleOverrideSchema);
