import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { RiskEngineService } from './riskEngine.service';
import { AppError } from '../../common/errors/AppError';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';

const router = Router();
const adminRoles = ['admin', 'super_admin', 'risk_manager'] as const;

const overrideSchema = z.object({
  body: z.object({ score: z.number().min(0).max(100), reason: z.string().min(1) }),
  query: z.object({}).optional(),
  params: z.object({ userId: z.string().min(1) }),
});

router.get('/review-queue', requireAuth, requireRole(...adminRoles), asyncHandler(async (req, res) => {
  const { page, limit } = paginationParams(req.query);
  const { items, total } = await RiskEngineService.getReviewQueue(page, limit);
  res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
}));

router.get('/near-breach', requireAuth, requireRole(...adminRoles), asyncHandler(async (_req, res) => {
  const accounts = await RiskEngineService.getAccountsNearBreach();
  res.status(200).json({ success: true, data: accounts });
}));

router.post(
  '/override/:userId',
  requireAuth,
  requireRole('super_admin', 'risk_manager'),
  validate(overrideSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await RiskEngineService.overrideRiskScore(req.params.userId, req.auth.sub, req.body.score, req.body.reason);
    res.status(200).json({ success: true, data: result });
  }),
);

export default router;
