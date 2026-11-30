import { Router } from 'express';
import { AuthController } from './auth.controller';
import { validate } from '../../common/middleware/validate';
import { requireAuth, requireAuthDuringPasswordReset } from '../../common/middleware/auth';
import {
  authRateLimiter,
  loginAccountRateLimiter,
  loginTargetRateLimiter,
  registerAccountRateLimiter,
  twoFactorAccountRateLimiter,
  forgotPasswordAccountRateLimiter,
  resetPasswordAccountRateLimiter,
  verificationEmailRateLimiter,
} from '../../common/middleware/rateLimiter';
import {
  registerSchema,
  loginSchema,
  refreshSchema,
  changePasswordSchema,
  forcedPasswordResetSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  loginTwoFactorSchema,
  twoFactorConfirmSchema,
  twoFactorDisableSchema,
} from './auth.validation';

const router = Router();

router.post('/register', authRateLimiter, registerAccountRateLimiter, validate(registerSchema), AuthController.register);
router.post('/login', authRateLimiter, loginAccountRateLimiter, loginTargetRateLimiter, validate(loginSchema), AuthController.login);
router.post(
  '/login/2fa',
  authRateLimiter,
  twoFactorAccountRateLimiter,
  validate(loginTwoFactorSchema),
  AuthController.loginTwoFactor,
);
router.post('/refresh', authRateLimiter, validate(refreshSchema), AuthController.refresh);
router.post('/logout', requireAuthDuringPasswordReset, validate(refreshSchema), AuthController.logout);
router.post('/logout-all', requireAuth, AuthController.logoutAll);
router.post('/change-password', requireAuth, validate(changePasswordSchema), AuthController.changePassword);
router.post('/forced-password-reset', requireAuthDuringPasswordReset, validate(forcedPasswordResetSchema), AuthController.forcedPasswordReset);
router.post(
  '/forgot-password',
  authRateLimiter,
  forgotPasswordAccountRateLimiter,
  validate(forgotPasswordSchema),
  AuthController.forgotPassword,
);
router.post(
  '/reset-password',
  authRateLimiter,
  resetPasswordAccountRateLimiter,
  validate(resetPasswordSchema),
  AuthController.resetPassword,
);
router.post('/verify-email', authRateLimiter, validate(verifyEmailSchema), AuthController.verifyEmail);
router.post('/resend-verification', requireAuth, verificationEmailRateLimiter, AuthController.resendVerification);
router.post('/2fa/setup', requireAuth, authRateLimiter, AuthController.twoFactorSetup);
router.post('/2fa/confirm', requireAuth, authRateLimiter, validate(twoFactorConfirmSchema), AuthController.twoFactorConfirm);
router.post('/2fa/disable', requireAuth, authRateLimiter, validate(twoFactorDisableSchema), AuthController.twoFactorDisable);
router.get('/me', requireAuthDuringPasswordReset, AuthController.me);

export default router;
