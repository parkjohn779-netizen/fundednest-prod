import { Request, Response } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { AccountsService } from './accounts.service';
import { AppError } from '../../common/errors/AppError';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';

export const AccountsController = {
  provision: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await AccountsService.provisionAccount(req.body, req.auth.sub);
    res.status(201).json({
      success: true,
      data: {
        accountId: result.account._id,
        accountNumber: result.account.accountNumber,
        tradingLogin: result.account.tradingLogin,
        userId: result.user._id,
      },
    });
  }),

  bulkCsv: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const results = await AccountsService.bulkCreateFromCsv(req.body.rows, req.auth.sub);
    res.status(201).json({ success: true, data: results });
  }),

  gift: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await AccountsService.giftAccount(req.body, req.auth.sub);
    res.status(201).json({ success: true, data: { accountId: result.account._id, accountNumber: result.account.accountNumber } });
  }),

  clone: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await AccountsService.cloneAccount(req.body.sourceAccountId, req.auth.sub, req.body.email);
    res.status(201).json({ success: true, data: { accountId: result.account._id, accountNumber: result.account.accountNumber } });
  }),

  upgradeDowngrade: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const account = await AccountsService.upgradeDowngradeAccount(req.params.id, Number(req.body.newAccountSize), req.auth.sub);
    res.status(200).json({ success: true, data: account });
  }),

  updateRules: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await AccountsService.updateAccountRules(req.params.id, req.body.changes, String(req.body.reason), req.auth.sub);
    res.status(200).json({ success: true, data: result });
  }),

  effectiveRules: asyncHandler(async (req: Request, res: Response) => {
    res.status(200).json({ success: true, data: await AccountsService.getEffectiveRules(req.params.id) });
  }),

  adjustBalance: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const account = await AccountsService.adjustBalance(req.params.id, Number(req.body.amount), String(req.body.reason), req.auth.sub);
    res.status(200).json({ success: true, data: account });
  }),

  suspend: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const account = await AccountsService.setAccountLifecycleStatus(req.params.id, 'suspended', req.auth.sub, req.body.reason);
    res.status(200).json({ success: true, data: account });
  }),

  freeze: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const account = await AccountsService.setAccountLifecycleStatus(req.params.id, 'frozen', req.auth.sub, req.body.reason);
    res.status(200).json({ success: true, data: account });
  }),

  restore: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const account = await AccountsService.setAccountLifecycleStatus(req.params.id, 'active', req.auth.sub, req.body.reason);
    res.status(200).json({ success: true, data: account });
  }),

  delete: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const account = await AccountsService.deleteAccount(req.params.id, req.auth.sub);
    res.status(200).json({ success: true, data: account });
  }),

  loginAsTrader: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const user = await AccountsService.loginAsTrader(req.auth.sub, req.params.userId, req.body.reason);
    res.status(200).json({ success: true, data: { userId: user._id, email: user.email } });
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const account = await AccountsService.getAccountById(req.params.id);
    const staffRoles = ['admin', 'super_admin', 'risk_manager'];
    if (!staffRoles.includes(req.auth.role) && String(account.userId) !== req.auth.sub) {
      throw AppError.notFound('Trading account not found');
    }
    res.status(200).json({ success: true, data: account });
  }),

  listMine: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const accounts = await AccountsService.listAccountsForUser(req.auth.sub);
    res.status(200).json({ success: true, data: accounts });
  }),

  leaderboard: asyncHandler(async (req: Request, res: Response) => {
    const leaderboard =
      req.query.mode === 'risk_adjusted' ? await AccountsService.getRiskAdjustedLeaderboard() : await AccountsService.getLeaderboard();
    res.status(200).json({ success: true, data: leaderboard });
  }),

  adminOverview: asyncHandler(async (_req: Request, res: Response) => {
    const stats = await AccountsService.getAdminOverviewStats();
    res.status(200).json({ success: true, data: stats });
  }),

  adminAnalytics: asyncHandler(async (_req: Request, res: Response) => {
    const stats = await AccountsService.getAnalytics();
    res.status(200).json({ success: true, data: stats });
  }),

  listForAdmin: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = paginationParams(req.query);
    const { items, total } = await AccountsService.listAccountsForAdmin(
      { status: req.query.status as string, accountKind: req.query.accountKind as string, search: req.query.search as string },
      page,
      limit,
    );
    res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
  }),
};
