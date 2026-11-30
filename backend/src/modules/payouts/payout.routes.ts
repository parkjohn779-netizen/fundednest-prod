import { Router } from 'express';
import { PayoutController } from './payout.controller';
import { validate } from '../../common/middleware/validate';
import { requireAuth, requireRole, requireStaffTwoFactor } from '../../common/middleware/auth';
import { requireAccountOwnership } from '../../common/middleware/accountOwnership';
import { requestPayoutSchema, reviewPayoutSchema, recordHistoricalPayoutSchema, markPaidSchema } from './payout.validation';

const router = Router();
const adminRoles = ['admin', 'super_admin', 'risk_manager'] as const;

router.get('/public', PayoutController.listPublic);
router.post('/', requireAuth, validate(requestPayoutSchema), PayoutController.request);
router.get('/me', requireAuth, PayoutController.listMine);
router.get('/eligibility/:accountId', requireAuth, requireAccountOwnership, PayoutController.eligibility);
router.get('/', requireAuth, requireRole(...adminRoles), PayoutController.listForAdmin);
router.post('/:id/review', requireAuth, requireRole(...adminRoles), requireStaffTwoFactor, validate(reviewPayoutSchema), PayoutController.review);
// Records money genuinely sent outside the app (pre-platform or by direct
// transfer) so it enters the ledger and earns a real certificate. Admin-only
// and audit-logged - see PayoutService.recordHistoricalPayout for the guards
// that keep this a record of a real payment rather than a way to assert one.
router.post(
  '/historical',
  requireAuth,
  requireRole('admin', 'super_admin'),
  requireStaffTwoFactor,
  validate(recordHistoricalPayoutSchema),
  PayoutController.recordHistorical,
);
router.post('/:id/mark-paid', requireAuth, requireRole(...adminRoles), requireStaffTwoFactor, validate(markPaidSchema), PayoutController.markPaid);

export default router;
