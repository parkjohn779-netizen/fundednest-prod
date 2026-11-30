import { TradingAccount } from '../models/TradingAccount';
import { logger } from '../config/logger';

/**
 * One-time data repair for accounts created before advanceAccountPhase
 * stopped setting status:'funded' (funded is now tracked via `phase` only,
 * status stays 'active' so the account remains tradable). Any account still
 * carrying the old status value is currently locked out of trading by
 * assertAccountTradable - this must run on every deploy until confirmed
 * clean, same self-healing pattern as the pricing seed.
 */
export async function migrateLegacyFundedStatus(): Promise<void> {
  const result = await TradingAccount.updateMany({ status: 'funded' }, { $set: { status: 'active' } });
  if (result.modifiedCount > 0) {
    logger.warn({ modifiedCount: result.modifiedCount }, 'Migrated legacy accounts from status=funded to status=active (funded tracked via phase only)');
  }
}
