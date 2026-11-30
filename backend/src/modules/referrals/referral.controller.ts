import { Request, Response } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { ReferralService } from './referral.service';
import { AppError } from '../../common/errors/AppError';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';

export const ReferralController = {
  me: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const [code, { referrals, totalEarned }] = await Promise.all([
      ReferralService.getMyCode(req.auth.sub),
      ReferralService.listForUser(req.auth.sub),
    ]);
    res.status(200).json({ success: true, data: { code, referrals, totalEarned } });
  }),

  listAll: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = paginationParams(req.query);
    const { items, total } = await ReferralService.listAll(page, limit);
    res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
  }),

  markPaid: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const referral = await ReferralService.markPaid(req.params.id, req.auth.sub);
    if (!referral) throw AppError.badRequest('Only qualified referrals can be marked paid');
    res.status(200).json({ success: true, data: referral });
  }),
};
