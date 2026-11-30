import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { UsersService } from './users.service';
import { updateProfileSchema } from './users.validation';
import { AppError } from '../../common/errors/AppError';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';

const router = Router();

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const user = await UsersService.getById(req.auth.sub);
    res.status(200).json({ success: true, data: user });
  }),
);

router.patch(
  '/me',
  requireAuth,
  validate(updateProfileSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const user = await UsersService.updateProfile(req.auth.sub, req.body);
    res.status(200).json({ success: true, data: user });
  }),
);

router.get(
  '/',
  requireAuth,
  requireRole('admin', 'super_admin', 'support', 'risk_manager'),
  asyncHandler(async (req, res) => {
    const { page, limit } = paginationParams(req.query);
    const { items, total } = await UsersService.listForAdmin(req.query.search as string | undefined, page, limit);
    res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
  }),
);

export default router;
