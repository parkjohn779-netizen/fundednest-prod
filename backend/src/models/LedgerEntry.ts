import { Schema, model, Document, Types } from 'mongoose';

export type LedgerEntryType =
  | 'LEDGER_INCEPTION'
  | 'INITIAL_BALANCE'
  | 'TRADE_REALIZED_PNL'
  | 'COMMISSION'
  | 'SWAP'
  | 'ADMIN_ADJUSTMENT'
  | 'PAYOUT_DEBIT'
  | 'RESET'
  | 'ACCOUNT_RESIZE'
  | 'SYSTEM_CORRECTION'
  | 'REVERSAL';

export interface ILedgerEntry extends Document {
  _id: Types.ObjectId;
  tradingAccountId: Types.ObjectId;
  type: LedgerEntryType;
  /** Signed delta applied to the account balance by this entry. */
  amount: number;
  /** Account balance immediately after this entry was applied, for point-in-time audit. */
  balanceAfter: number;
  /** Free-form human explanation - always populated for admin/system entries. */
  description?: string;
  /** Originating document (position, trade, payout, payment) so an entry is traceable to its cause. */
  referenceType?: string;
  referenceId?: string;
  /** Set only on REVERSAL entries: the entry this one cancels out. */
  reversalOf?: Types.ObjectId;
  createdBy?: Types.ObjectId;
  createdAt: Date;
}

const ledgerEntrySchema = new Schema<ILedgerEntry>(
  {
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount', required: true, index: true },
    type: {
      type: String,
      enum: [
        'LEDGER_INCEPTION',
        'INITIAL_BALANCE',
        'TRADE_REALIZED_PNL',
        'COMMISSION',
        'SWAP',
        'ADMIN_ADJUSTMENT',
        'PAYOUT_DEBIT',
        'RESET',
        'ACCOUNT_RESIZE',
        'SYSTEM_CORRECTION',
        'REVERSAL',
      ],
      required: true,
    },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    description: { type: String, maxlength: 1000 },
    referenceType: { type: String },
    referenceId: { type: String },
    reversalOf: { type: Schema.Types.ObjectId, ref: 'LedgerEntry' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

ledgerEntrySchema.index({ tradingAccountId: 1, createdAt: 1 });

/**
 * Append-only by construction: every mutating query middleware is blocked
 * at the model layer, so a correction is only expressible as a REVERSAL
 * plus a replacement entry. This is the difference between a ledger and a
 * table that happens to hold financial rows - an auditor can trust that no
 * historical entry was ever quietly edited.
 */
const BLOCKED_OPS = ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete'] as const;
for (const op of BLOCKED_OPS) {
  ledgerEntrySchema.pre(op as 'updateOne', function blockMutation() {
    throw new Error(`LedgerEntry is append-only: ${op} is not permitted. Record a REVERSAL entry instead.`);
  });
}
ledgerEntrySchema.pre('save', function blockEdit(next) {
  if (!this.isNew) return next(new Error('LedgerEntry is append-only: existing entries cannot be modified.'));
  next();
});

export const LedgerEntry = model<ILedgerEntry>('LedgerEntry', ledgerEntrySchema);
