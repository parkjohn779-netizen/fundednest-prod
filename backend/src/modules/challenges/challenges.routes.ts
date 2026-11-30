import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { ChallengesService } from './challenges.service';
import { createChallengePlanSchema, updateChallengePlanSchema, setActiveSchema } from './challenges.validation';
import { AppError } from '../../common/errors/AppError';

const router = Router();
const adminRoles = ['admin', 'super_admin'] as const;

router.get('/', requireAuth, requireRole(...adminRoles), asyncHandler(async (_req, res) => {
  const plans = await ChallengesService.listAll();
  res.status(200).json({ success: true, data: plans });
}));

router.post(
  '/',
  requireAuth,
  requireRole(...adminRoles),
  validate(createChallengePlanSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const plan = await ChallengesService.create(req.body, req.auth.sub);
    res.status(201).json({ success: true, data: plan });
  }),
);

router.patch(
  '/:id',
  requireAuth,
  requireRole(...adminRoles),
  validate(updateChallengePlanSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const plan = await ChallengesService.update(req.params.id, req.body, req.auth.sub);
    res.status(200).json({ success: true, data: plan });
  }),
);

router.patch(
  '/:id/active',
  requireAuth,
  requireRole(...adminRoles),
  validate(setActiveSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const plan = await ChallengesService.setActive(req.params.id, req.body.isActive, req.auth.sub);
    res.status(200).json({ success: true, data: plan });
  }),
);

export default router;
