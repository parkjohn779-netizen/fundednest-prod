import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { FraudEngineService } from './fraudEngine.service';
import { getScalpingAnalytics } from './scalpingAnalytics.service';
import { AppError } from '../../common/errors/AppError';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';

const router = Router();
const adminRoles = ['admin', 'super_admin', 'risk_manager'] as const;

const reviewSchema = z.object({
  body: z.object({ outcome: z.enum(['confirmed', 'dismissed']) }),
  query: z.object({}).optional(),
  params: z.object({ signalId: z.string().min(1) }),
});

const suspendSchema = z.object({
  body: z.object({ reason: z.string().min(1) }),
  query: z.object({}).optional(),
  params: z.object({ userId: z.string().min(1) }),
});

// Reactivating deliberately doesn't collect a reason in the admin UI (see
// accounts.validation.ts's restoreSchema for the same precedent) - reason
// must accept "" here, not just an absent field, or every reactivate 400s.
const reactivateSchema = z.object({
  body: z.object({ reason: z.string().max(1000).optional() }),
  query: z.object({}).optional(),
  params: z.object({ userId: z.string().min(1) }),
});

router.get('/review-queue', requireAuth, requireRole(...adminRoles), asyncHandler(async (req, res) => {
  const { page, limit } = paginationParams(req.query);
  const { items, total } = await FraudEngineService.getReviewQueue(page, limit);
  res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
}));

router.post(
  '/signals/:signalId/review',
  requireAuth,
  requireRole(...adminRoles),
  validate(reviewSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const signal = await FraudEngineService.reviewSignal(req.params.signalId, req.auth.sub, req.body.outcome);
    res.status(200).json({ success: true, data: signal });
  }),
);

router.post(
  '/users/:userId/suspend',
  requireAuth,
  requireRole('admin', 'super_admin'),
  validate(suspendSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const user = await FraudEngineService.suspendUser(req.params.userId, req.auth.sub, req.body.reason, req.auth.role);
    res.status(200).json({ success: true, data: user });
  }),
);

router.post(
  '/users/:userId/reactivate',
  requireAuth,
  requireRole('admin', 'super_admin'),
  validate(reactivateSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const user = await FraudEngineService.reactivateUser(req.params.userId, req.auth.sub, req.body.reason);
    res.status(200).json({ success: true, data: user });
  }),
);

router.get('/scalping-analytics', requireAuth, requireRole(...adminRoles), asyncHandler(async (_req, res) => {
  const profiles = await getScalpingAnalytics();
  res.status(200).json({ success: true, data: profiles });
}));

export default router;
