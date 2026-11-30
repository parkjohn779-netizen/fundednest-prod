import { Router } from 'express';
import { ContactController } from './contact.controller';
import { validate } from '../../common/middleware/validate';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { contactRateLimiter } from '../../common/middleware/rateLimiter';
import { submitContactMessageSchema } from './contact.validation';

const router = Router();
const adminRoles = ['admin', 'super_admin', 'risk_manager'] as const;

// Public - anyone on the marketing site can submit, no account needed.
router.post('/', contactRateLimiter, validate(submitContactMessageSchema), ContactController.submit);

router.get('/', requireAuth, requireRole(...adminRoles), ContactController.listForAdmin);
router.patch('/:id/read', requireAuth, requireRole(...adminRoles), ContactController.markRead);

export default router;
