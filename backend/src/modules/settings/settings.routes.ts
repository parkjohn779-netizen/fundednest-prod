import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { SettingsService } from './settings.service';
import { AppError } from '../../common/errors/AppError';

const router = Router();

const setSettingSchema = z.object({
  body: z.object({ value: z.unknown(), description: z.string().optional() }),
  query: z.object({}).optional(),
  params: z.object({ key: z.string().min(1) }),
});

router.get('/', requireAuth, requireRole('admin', 'super_admin'), asyncHandler(async (_req, res) => {
  const settings = await SettingsService.getAll();
  res.status(200).json({ success: true, data: settings });
}));

router.get('/:key', requireAuth, requireRole('admin', 'super_admin'), asyncHandler(async (req, res) => {
  const setting = await SettingsService.get(req.params.key);
  res.status(200).json({ success: true, data: setting });
}));

router.put(
  '/:key',
  requireAuth,
  requireRole('super_admin'),
  validate(setSettingSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    const setting = await SettingsService.set(req.params.key, req.body.value, req.auth.sub, req.body.description);
    res.status(200).json({ success: true, data: setting });
  }),
);

export default router;
