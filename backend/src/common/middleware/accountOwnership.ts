import { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/AppError';
import { asyncHandler } from './asyncHandler';
import { TradingAccount } from '../../models/TradingAccount';

const STAFF_ROLES = ['admin', 'super_admin', 'risk_manager'];

/**
 * Every account-scoped route (positions, orders, trade history, equity
 * history, payout eligibility, ...) takes :accountId from the URL with no
 * inherent link back to the caller - without this check, any authenticated
 * trader could read another trader's account by guessing/enumerating its id.
 * Staff roles are exempt since they legitimately need cross-account access.
 */
export const requireAccountOwnership = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  if (!req.auth) throw AppError.unauthorized();
  if (STAFF_ROLES.includes(req.auth.role)) return next();

  const account = await TradingAccount.findById(req.params.accountId).select('userId');
  if (!account || String(account.userId) !== req.auth.sub) {
    throw AppError.notFound('Trading account not found');
  }

  next();
});
