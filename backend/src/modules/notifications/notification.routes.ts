import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { requireAuth } from '../../common/middleware/auth';
import { NotificationService } from './notification.service';
import { AppError } from '../../common/errors/AppError';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';

const router = Router();

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const audience = req.auth.role === 'trader' ? 'trader' : 'admin';
    // Default limit stays 50 (rather than the shared helper's usual 20) so
    // the notification-bell dropdown - which calls this same endpoint with
    // no query params - keeps showing as many recent alerts as it always
    // has; the admin/notifications full page passes its own page/limit.
    const paged = paginationParams(req.query);
    const { page } = paged;
    const limit = req.query.limit ? paged.limit : 50;
    const { items, total } = await NotificationService.listForUser(req.auth.sub, audience, page, limit);
    res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
  }),
);

router.patch(
  '/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const audience = req.auth.role === 'trader' ? 'trader' : 'admin';
    const notification = await NotificationService.markRead(req.params.id, req.auth.sub, audience);
    res.status(200).json({ success: true, data: notification });
  }),
);

export default router;
