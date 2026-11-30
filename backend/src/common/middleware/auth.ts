import { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/AppError';
import { verifyAccessToken } from '../../modules/auth/jwt.util';
import { ApiKeyService } from '../../modules/api-keys/apiKey.service';
import { User, UserRole } from '../../models/User';
import { asyncHandler } from './asyncHandler';

/**
 * A signature-valid, unexpired access token is not enough on its own:
 * suspendUser (fraud-engine), changePassword, and logoutAllDevices all bump
 * the user's tokenVersion specifically so already-issued tokens are meant
 * to stop working immediately - but nothing on this request path ever
 * compared the token's embedded tokenVersion against the current one, and
 * a suspended user's status was never checked here either. Previously that
 * meant a suspended/fraud-flagged trader kept placing orders on a live
 * account for the rest of their token's 15-minute lifetime regardless.
 */
async function authenticate(req: Request, next: NextFunction, allowPendingPasswordReset: boolean) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return next(AppError.unauthorized('Missing access token'));
  }

  const token = header.slice('Bearer '.length);

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return next(AppError.unauthorized('Invalid or expired access token'));
  }

  const user = await User.findById(payload.sub).select('tokenVersion status mustResetPassword').lean();
  if (!user || user.tokenVersion !== payload.tokenVersion || user.status !== 'active') {
    return next(AppError.unauthorized('Session is no longer valid'));
  }

  if (user.mustResetPassword && !allowPendingPasswordReset) {
    return next(new AppError('You must set a new password before continuing', 403, 'PASSWORD_RESET_REQUIRED'));
  }

  req.auth = payload;
  next();
}

export const requireAuth = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => authenticate(req, next, false));

/** For the few routes a trader needs in order to get through a forced password reset. */
export const requireAuthDuringPasswordReset = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => authenticate(req, next, true));

/**
 * Money and account-power actions need staff to have 2FA on. It gates the
 * action rather than login so that staff can still sign in to enrol.
 */
export const requireStaffTwoFactor = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  if (!req.auth) return next(AppError.unauthorized());
  const user = await User.findById(req.auth.sub).select('twoFactorEnabled').lean();
  if (!user?.twoFactorEnabled) {
    return next(new AppError('Turn on two-factor authentication in your profile to do this', 403, 'STAFF_2FA_REQUIRED'));
  }
  next();
});

/**
 * Accepts either a JWT (X-Web dashboard/mobile) or an X-API-Key header
 * (algo traders scripting against the trading endpoints directly). Both
 * paths populate req.auth identically, so every downstream ownership check
 * (assertOwnerOrStaff, requireAccountOwnership, ...) works unchanged
 * regardless of which credential the caller used.
 */
export const requireAuthOrApiKey = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const apiKeyHeader = req.headers['x-api-key'];
  if (typeof apiKeyHeader === 'string' && apiKeyHeader) {
    const auth = await ApiKeyService.verify(apiKeyHeader);
    if (!auth) throw AppError.unauthorized('Invalid or revoked API key');
    req.auth = auth;
    return next();
  }

  return requireAuth(req, res, next);
});

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(AppError.unauthorized());
    if (!roles.includes(req.auth.role)) {
      return next(AppError.forbidden('You do not have permission to perform this action'));
    }
    next();
  };
}
