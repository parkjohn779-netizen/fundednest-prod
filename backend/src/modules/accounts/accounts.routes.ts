import { Router } from 'express';
import { AccountsController } from './accounts.controller';
import { validate } from '../../common/middleware/validate';
import { requireAuth, requireRole, requireStaffTwoFactor } from '../../common/middleware/auth';
import {
  adminProvisionAccountSchema,
  bulkCsvSchema,
  cloneAccountSchema,
  upgradeDowngradeSchema,
  suspendSchema,
  restoreSchema,
  loginAsTraderSchema,
  adjustBalanceSchema,
  updateAccountRulesSchema,
} from './accounts.validation';

const router = Router();
const adminRoles = ['admin', 'super_admin'] as const;

router.get('/me', requireAuth, AccountsController.listMine);
router.get('/leaderboard', requireAuth, AccountsController.leaderboard);
router.get('/:id', requireAuth, AccountsController.getById);

router.get('/', requireAuth, requireRole(...adminRoles), AccountsController.listForAdmin);
router.get('/admin/overview', requireAuth, requireRole(...adminRoles), AccountsController.adminOverview);
router.get('/admin/analytics', requireAuth, requireRole(...adminRoles), AccountsController.adminAnalytics);
router.post('/admin/provision', requireAuth, requireRole(...adminRoles), validate(adminProvisionAccountSchema), AccountsController.provision);
router.post('/admin/bulk-csv', requireAuth, requireRole(...adminRoles), requireStaffTwoFactor, validate(bulkCsvSchema), AccountsController.bulkCsv);
router.post('/admin/gift', requireAuth, requireRole(...adminRoles), requireStaffTwoFactor, validate(adminProvisionAccountSchema), AccountsController.gift);
router.post('/admin/clone', requireAuth, requireRole(...adminRoles), requireStaffTwoFactor, validate(cloneAccountSchema), AccountsController.clone);
router.patch('/:id/upgrade-downgrade', requireAuth, requireRole(...adminRoles), requireStaffTwoFactor, validate(upgradeDowngradeSchema), AccountsController.upgradeDowngrade);
router.get('/:id/effective-rules', requireAuth, requireRole(...adminRoles), AccountsController.effectiveRules);
router.patch('/:id/rules', requireAuth, requireRole(...adminRoles), validate(updateAccountRulesSchema), AccountsController.updateRules);
router.post('/:id/adjust-balance', requireAuth, requireRole(...adminRoles), requireStaffTwoFactor, validate(adjustBalanceSchema), AccountsController.adjustBalance);
router.post('/:id/suspend', requireAuth, requireRole(...adminRoles), validate(suspendSchema), AccountsController.suspend);
router.post('/:id/freeze', requireAuth, requireRole(...adminRoles), validate(suspendSchema), AccountsController.freeze);
router.post('/:id/restore', requireAuth, requireRole(...adminRoles), validate(restoreSchema), AccountsController.restore);
router.delete('/:id', requireAuth, requireRole('super_admin'), AccountsController.delete);
router.post(
  '/admin/login-as-trader/:userId',
  requireAuth,
  requireRole('super_admin'),
  validate(loginAsTraderSchema),
  AccountsController.loginAsTrader,
);

export default router;
