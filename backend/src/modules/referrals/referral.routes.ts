import { Router } from 'express';
import { ReferralController } from './referral.controller';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { markReferralPaidSchema } from './referral.validation';

const router = Router();
const adminRoles = ['admin', 'super_admin'] as const;

router.get('/me', requireAuth, ReferralController.me);
router.get('/admin/all', requireAuth, requireRole(...adminRoles), ReferralController.listAll);
router.post('/admin/:id/mark-paid', requireAuth, requireRole(...adminRoles), validate(markReferralPaidSchema), ReferralController.markPaid);

export default router;
