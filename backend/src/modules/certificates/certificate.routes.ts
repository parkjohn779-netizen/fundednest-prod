import { Router } from 'express';
import { CertificateController } from './certificate.controller';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { requireAccountOwnership } from '../../common/middleware/accountOwnership';
import { validate } from '../../common/middleware/validate';
import { issuePhaseClearanceSchema, setPayoutCertificateListingSchema } from './certificate.validation';

const router = Router();
const adminRoles = ['admin', 'super_admin'] as const;

// Deliberately public, no auth - the entire point is that a stranger can
// verify a certificate's authenticity against FundedNest' own server
// without needing an account or the trader's cooperation.
router.get('/verify/:certId', CertificateController.verify);

// Public feed for the marketing payouts page - real, individually-issued
// payout certificates (see PayoutCertificate model for how this differs
// from the anonymized live /payouts/public feed).
router.get('/payouts/public', CertificateController.listPublicPayoutCertificates);

// Public - the QR is meant to be scanned by a stranger with no account, so
// it can't sit behind auth.
router.get('/:certId/qr.png', CertificateController.qrCode);

router.get('/account/:accountId', requireAuth, requireAccountOwnership, CertificateController.getForAccount);

router.get('/admin/user/:userId', requireAuth, requireRole(...adminRoles), CertificateController.adminListForUser);
router.post(
  '/admin/accounts/:accountId/issue-phase-clearance',
  requireAuth,
  requireRole(...adminRoles),
  validate(issuePhaseClearanceSchema),
  CertificateController.adminIssuePhaseClearance,
);
router.post('/admin/accounts/:accountId/issue-funded', requireAuth, requireRole(...adminRoles), CertificateController.adminIssueFunded);
router.post('/admin/payouts/:payoutId/issue', requireAuth, requireRole(...adminRoles), CertificateController.adminIssuePayout);

// The public showcase's admin surface. Real payouts are invisible on the
// marketing site until an admin publishes them here with a consent
// reference - see CertificateService.setPublicListing.
router.get('/admin/payout-certificates', requireAuth, requireRole(...adminRoles), CertificateController.adminListPayoutCertificates);
router.patch(
  '/admin/payout-certificates/:certId/listing',
  requireAuth,
  requireRole(...adminRoles),
  validate(setPayoutCertificateListingSchema),
  CertificateController.adminSetPayoutCertificateListing,
);

export default router;
