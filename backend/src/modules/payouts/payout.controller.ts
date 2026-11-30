import { Request, Response } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { PayoutService } from './payout.service';
import { AppError } from '../../common/errors/AppError';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';

export const PayoutController = {
  eligibility: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await PayoutService.getEligibility(req.params.accountId);
    res.status(200).json({ success: true, data: result });
  }),

  recordHistorical: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await PayoutService.recordHistoricalPayout(req.body, { id: req.auth.sub, role: req.auth.role });
    res.status(201).json({ success: true, data: result });
  }),

  request: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const { tradingAccountId, requestedAmount, payoutMethod, payoutDestination } = req.body;
    const payout = await PayoutService.requestPayout(tradingAccountId, requestedAmount, payoutMethod, payoutDestination, req.auth);
    res.status(201).json({ success: true, data: payout });
  }),

  review: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const payout = await PayoutService.review(req.params.id, req.auth.sub, req.body.decision, req.body.notes, req.auth.role);
    res.status(200).json({ success: true, data: payout });
  }),

  markPaid: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const payout = await PayoutService.markPaid(req.params.id, req.auth.sub, req.body.paymentReference, req.auth.role);
    res.status(200).json({ success: true, data: payout });
  }),

  listMine: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const { page, limit } = paginationParams(req.query);
    const { items, total } = await PayoutService.listForUser(req.auth.sub, page, limit);
    res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
  }),

  listForAdmin: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = paginationParams(req.query);
    const { items, total } = await PayoutService.listForAdmin(req.query.status as string | undefined, page, limit);
    res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
  }),

  listPublic: asyncHandler(async (_req: Request, res: Response) => {
    const payouts = await PayoutService.listPublic();
    res.status(200).json({ success: true, data: payouts });
  }),
};
