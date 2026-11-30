import { Router } from 'express';
import { PaymentsController } from './payments.controller';
import { validate } from '../../common/middleware/validate';
import { requireAuth, requireRole, requireStaffTwoFactor } from '../../common/middleware/auth';
import { paymentRateLimiter } from '../../common/middleware/rateLimiter';
import {
  createCheckoutSchema,
  refundSchema,
  validateCouponSchema,
  createCouponSchema,
  setCouponActiveSchema,
  verifyRazorpayPaymentSchema,
} from './payments.validation';

const router = Router();
const adminRoles = ['admin', 'super_admin'] as const;

// NOTE: the webhook routes are mounted separately in app.ts with raw-body
// parsing (before the global JSON body parser) so Stripe/Razorpay signature
// verification can hash the exact bytes received.

router.post('/checkout', requireAuth, paymentRateLimiter, validate(createCheckoutSchema), PaymentsController.createCheckout);
router.post(
  '/razorpay/verify',
  requireAuth,
  paymentRateLimiter,
  validate(verifyRazorpayPaymentSchema),
  PaymentsController.verifyRazorpayPayment,
);
router.post('/coupons/validate', requireAuth, paymentRateLimiter, validate(validateCouponSchema), PaymentsController.validateCoupon);
router.get('/me', requireAuth, PaymentsController.listMine);
router.get('/admin/revenue', requireAuth, requireRole(...adminRoles), PaymentsController.revenueStats);
router.get('/admin/all', requireAuth, requireRole(...adminRoles), PaymentsController.listAll);
router.get('/admin/coupons', requireAuth, requireRole(...adminRoles), PaymentsController.listCoupons);
router.post('/admin/coupons', requireAuth, requireRole(...adminRoles), validate(createCouponSchema), PaymentsController.createCoupon);
router.patch('/admin/coupons/:id', requireAuth, requireRole(...adminRoles), validate(setCouponActiveSchema), PaymentsController.setCouponActive);
router.get('/:id/invoice', requireAuth, PaymentsController.invoice);
router.post('/:id/refund', requireAuth, requireRole(...adminRoles), requireStaffTwoFactor, validate(refundSchema), PaymentsController.refund);

export default router;
