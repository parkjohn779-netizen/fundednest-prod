import { Router } from 'express';
import { LeadsController } from './leads.controller';
import { validate } from '../../common/middleware/validate';
import { adsLeadRateLimiter } from '../../common/middleware/rateLimiter';
import { submitAdLeadSchema } from './leads.validation';

const router = Router();

// Public - the /ads landing page form, reachable by anyone who clicks a
// Meta ad, no account needed.
router.post('/ads', adsLeadRateLimiter, validate(submitAdLeadSchema), LeadsController.submitAdLead);

export default router;
