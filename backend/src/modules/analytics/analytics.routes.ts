import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { getEconomicsSnapshot } from './economics.service';

const router = Router();

router.get(
  '/economics',
  requireAuth,
  requireRole('admin', 'super_admin', 'risk_manager'),
  asyncHandler(async (_req, res) => {
    res.status(200).json({ success: true, data: await getEconomicsSnapshot() });
  }),
);

export default router;
