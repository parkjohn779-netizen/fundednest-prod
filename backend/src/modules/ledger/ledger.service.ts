import { Types } from 'mongoose';
import { LedgerEntry, ILedgerEntry, LedgerEntryType } from '../../models/LedgerEntry';
import { TradingAccount } from '../../models/TradingAccount';
import { logger } from '../../config/logger';

export interface RecordEntryInput {
  tradingAccountId: Types.ObjectId | string;
  type: LedgerEntryType;
  amount: number;
  balanceAfter: number;
  description?: string;
  referenceType?: string;
  referenceId?: string;
  createdBy?: string;
}

export const LedgerService = {
  /**
   * Appends one entry. Deliberately best-effort and non-throwing: the
   * ledger is an audit RECORD of balance movements that have already been
   * applied atomically upstream, so a ledger write failing must never
   * unwind or block a completed trade settlement. A miss shows up as a
   * derived-vs-stored divergence on the next reconciliation sweep, which is
   * exactly the alarm that should fire - far safer than failing a close and
   * leaving a trader with an unclosable position.
   */
  async record(input: RecordEntryInput): Promise<ILedgerEntry | null> {
    try {
      return await LedgerEntry.create({
        tradingAccountId: input.tradingAccountId,
        type: input.type,
        amount: Math.round(input.amount * 100) / 100,
        balanceAfter: Math.round(input.balanceAfter * 100) / 100,
        description: input.description,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        createdBy: input.createdBy,
      });
    } catch (err) {
      logger.error({ err, ...input }, 'Failed to append ledger entry - reconciliation will flag the divergence');
      return null;
    }
  },

  /** Sum of every entry for an account - the balance the ledger says this account should hold. */
  async derivedBalance(tradingAccountId: Types.ObjectId | string): Promise<number> {
    const [row] = await LedgerEntry.aggregate<{ total: number }>([
      { $match: { tradingAccountId: new Types.ObjectId(String(tradingAccountId)) } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    return Math.round((row?.total ?? 0) * 100) / 100;
  },

  /**
   * Reverses an entry by appending its inverse - the ONLY legal correction
   * path, since the model blocks edits and deletes outright.
   */
  async reverse(entryId: string, reason: string, adminId?: string): Promise<ILedgerEntry | null> {
    const original = await LedgerEntry.findById(entryId);
    if (!original) return null;

    const account = await TradingAccount.findById(original.tradingAccountId).select('balance');
    const balanceAfter = account ? account.balance : original.balanceAfter - original.amount;

    return LedgerEntry.create({
      tradingAccountId: original.tradingAccountId,
      type: 'REVERSAL',
      amount: -original.amount,
      balanceAfter,
      description: reason,
      reversalOf: original._id,
      createdBy: adminId,
    });
  },

  /**
   * Idempotently opens a ledger for an account that predates it, anchoring
   * at its current balance. Without this, every historical account would
   * reconcile as a huge divergence forever; with it, the ledger is
   * authoritative from inception forward and never claims to know history
   * it wasn't present for. Never modifies the account balance.
   */
  async ensureInception(tradingAccountId: Types.ObjectId | string): Promise<boolean> {
    const existing = await LedgerEntry.exists({ tradingAccountId });
    if (existing) return false;

    const account = await TradingAccount.findById(tradingAccountId).select('balance accountNumber');
    if (!account) return false;

    await LedgerService.record({
      tradingAccountId: account._id,
      type: 'LEDGER_INCEPTION',
      amount: account.balance,
      balanceAfter: account.balance,
      description: 'Ledger opened at the account balance in effect when formal ledgering was introduced',
    });
    return true;
  },
};
