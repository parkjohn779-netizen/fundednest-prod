import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { requireAccountOwnership } from '../../common/middleware/accountOwnership';
import { validate } from '../../common/middleware/validate';
import { RuleEngineService } from './ruleEngine.service';
import { RuleViolation } from '../../models/RuleViolation';
import { AppError } from '../../common/errors/AppError';

const router = Router();
const adminRoles = ['admin', 'super_admin', 'risk_manager'] as const;

const adminAdvanceSchema = z.object({
  body: z.object({ reason: z.string().min(1) }),
  query: z.object({}).optional(),
  params: z.object({ accountId: z.string().min(1) }),
});

router.get(
  '/accounts/:accountId/status',
  requireAuth,
  requireAccountOwnership,
  asyncHandler(async (req, res) => {
    const status = await RuleEngineService.getAccountRuleStatus(req.params.accountId);
    res.status(200).json({ success: true, data: status });
  }),
);

router.get(
  '/accounts/:accountId/violations',
  requireAuth,
  requireAccountOwnership,
  asyncHandler(async (req, res) => {
    const violations = await RuleViolation.find({ tradingAccountId: req.params.accountId }).sort({ triggeredAt: -1 });
    res.status(200).json({ success: true, data: violations });
  }),
);

// Admin override - advances an account past its current phase regardless of
// profit target, consistency rule, or minimum trading days (see
// RuleEngineService.adminForceAdvancePhase for when this is appropriate).
router.post(
  '/accounts/:accountId/admin-advance-phase',
  requireAuth,
  requireRole(...adminRoles),
  validate(adminAdvanceSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const account = await RuleEngineService.adminForceAdvancePhase(req.params.accountId, req.auth.sub, req.body.reason);
    res.status(200).json({ success: true, data: account });
  }),
);

export default router;
