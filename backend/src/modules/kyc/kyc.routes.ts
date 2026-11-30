import { Router, Request, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, requireRole, requireStaffTwoFactor } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { AppError } from '../../common/errors/AppError';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';
import { KycService, MAX_KYC_FILE_BYTES } from './kyc.service';

const router = Router();
const staffRoles = ['admin', 'super_admin', 'risk_manager'] as const;

// In memory, never on disk: the bytes go straight to the database.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_KYC_FILE_BYTES, files: 2 } }).fields([
  { name: 'identity', maxCount: 1 },
  { name: 'address', maxCount: 1 },
]);

const reviewSchema = z.object({
  body: z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(500).optional() }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

router.get('/me', requireAuth, asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json({ success: true, data: await KycService.statusFor(req.auth!.sub) });
}));

router.post('/', requireAuth, requireRole('trader'), (req, res, next) => {
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) return next(AppError.badRequest(err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be 8 MB or smaller' : err.message));
    next(err);
  });
}, asyncHandler(async (req: Request, res: Response) => {
  const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
  const result = await KycService.submit(req.auth!.sub, { identity: files.identity?.[0], address: files.address?.[0] });
  res.status(201).json({ success: true, data: result });
}));

router.get('/admin', requireAuth, requireRole(...staffRoles), asyncHandler(async (req: Request, res: Response) => {
  const { page, limit } = paginationParams(req.query);
  const { items, total } = await KycService.list(req.query.status as string | undefined, page, limit);
  res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
}));

router.get('/admin/:id/documents/:index', requireAuth, requireRole(...staffRoles), asyncHandler(async (req: Request, res: Response) => {
  const { stream, contentType } = await KycService.openDocument(req.params.id, Number(req.params.index), req.auth!.sub);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  stream.on('error', () => res.destroy()).pipe(res);
}));

router.post('/admin/:id/review', requireAuth, requireRole(...staffRoles), requireStaffTwoFactor, validate(reviewSchema), asyncHandler(async (req: Request, res: Response) => {
  const submission = await KycService.review(req.params.id, req.auth!.sub, req.body.decision, req.body.note);
  res.status(200).json({ success: true, data: submission });
}));

export default router;
