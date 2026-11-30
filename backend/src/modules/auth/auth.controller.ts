import { Request, Response } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { AuthService } from './auth.service';
import { TwoFactorService } from './twoFactor.service';
import { AppError } from '../../common/errors/AppError';
import { IUser } from '../../models/User';

function deviceContext(req: Request) {
  return {
    ip: req.clientIp ?? '0.0.0.0',
    deviceFingerprint: req.deviceFingerprint ?? 'unknown',
    userAgent: req.headers['user-agent'],
  };
}

function sanitizeUser(user: IUser) {
  const obj = user.toObject() as Record<string, unknown>;
  delete obj.passwordHash;
  delete obj.twoFactorSecret;
  delete obj.twoFactorBackupCodes;
  return obj;
}

export const AuthController = {
  register: asyncHandler(async (req: Request, res: Response) => {
    const result = await AuthService.register(req.body, deviceContext(req));
    res.status(201).json({
      success: true,
      data: { user: sanitizeUser(result.user), accessToken: result.accessToken, refreshToken: result.refreshToken },
    });
  }),

  login: asyncHandler(async (req: Request, res: Response) => {
    const { email, password } = req.body;
    const result = await AuthService.login(email, password, deviceContext(req));

    if (result.requiresTwoFactor) {
      return res.status(200).json({ success: true, data: { requiresTwoFactor: true, challengeToken: result.challengeToken } });
    }

    res.status(200).json({
      success: true,
      data: { requiresTwoFactor: false, user: sanitizeUser(result.user), accessToken: result.accessToken, refreshToken: result.refreshToken },
    });
  }),

  loginTwoFactor: asyncHandler(async (req: Request, res: Response) => {
    const { challengeToken, code } = req.body;
    const result = await AuthService.completeTwoFactorLogin(challengeToken, code, deviceContext(req));
    res.status(200).json({
      success: true,
      data: { user: sanitizeUser(result.user), accessToken: result.accessToken, refreshToken: result.refreshToken },
    });
  }),

  twoFactorSetup: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await TwoFactorService.beginSetup(req.auth.sub);
    res.status(200).json({ success: true, data: result });
  }),

  twoFactorConfirm: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await TwoFactorService.confirmSetup(req.auth.sub, req.body.token);
    res.status(200).json({ success: true, data: result });
  }),

  twoFactorDisable: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    await TwoFactorService.disable(req.auth.sub, req.body.password, req.body.token);
    res.status(200).json({ success: true, data: null });
  }),

  refresh: asyncHandler(async (req: Request, res: Response) => {
    const result = await AuthService.refresh(req.body.refreshToken, deviceContext(req));
    res.status(200).json({
      success: true,
      data: { user: sanitizeUser(result.user), accessToken: result.accessToken, refreshToken: result.refreshToken },
    });
  }),

  logout: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    await AuthService.logout(req.auth.sub, req.body.refreshToken);
    res.status(200).json({ success: true, data: null });
  }),

  logoutAll: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    await AuthService.logoutAllDevices(req.auth.sub);
    res.status(200).json({ success: true, data: null });
  }),

  changePassword: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    await AuthService.changePassword(req.auth.sub, req.body.currentPassword, req.body.newPassword);
    res.status(200).json({ success: true, data: null });
  }),

  forcedPasswordReset: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const user = await AuthService.forcedPasswordReset(req.auth.sub, req.body.newPassword);
    res.status(200).json({ success: true, data: { user: sanitizeUser(user) } });
  }),

  forgotPassword: asyncHandler(async (req: Request, res: Response) => {
    await AuthService.requestPasswordReset(req.body.email);
    res.status(200).json({ success: true, data: null });
  }),

  verifyEmail: asyncHandler(async (req: Request, res: Response) => {
    await AuthService.verifyEmail(req.body.token);
    res.status(200).json({ success: true, data: { verified: true } });
  }),

  resendVerification: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    await AuthService.resendEmailVerification(req.auth.sub);
    res.status(200).json({ success: true, data: { sent: true } });
  }),

  resetPassword: asyncHandler(async (req: Request, res: Response) => {
    await AuthService.resetPassword(req.body.token, req.body.newPassword);
    res.status(200).json({ success: true, data: null });
  }),

  me: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    res.status(200).json({ success: true, data: { auth: req.auth } });
  }),
};
