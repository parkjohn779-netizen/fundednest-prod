import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { AppError } from '../../common/errors/AppError';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';
import { SupportService } from './support.service';

const router = Router();
const staffRoles = ['admin', 'super_admin', 'risk_manager'] as const;

const createSchema = z.object({
  body: z.object({
    category: z.enum(['account_billing', 'trading_platform', 'payouts', 'rules', 'technical', 'other']),
    subject: z.string().min(3).max(200),
    message: z.string().min(10).max(5000),
    tradingAccountId: z.string().min(1).optional(),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

const replySchema = z.object({
  body: z.object({ message: z.string().min(1).max(5000) }),
  query: z.object({}).optional(),
  params: z.object({ id: z.string().min(1) }),
});

const idSchema = z.object({
  body: z.object({}).optional(),
  query: z.object({}).optional(),
  params: z.object({ id: z.string().min(1) }),
});

router.post('/', requireAuth, validate(createSchema), asyncHandler(async (req, res) => {
  if (!req.auth) throw AppError.unauthorized();
  const ticket = await SupportService.createTicket(req.auth, req.body);
  res.status(201).json({ success: true, data: ticket });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  if (!req.auth) throw AppError.unauthorized();
  const { page, limit } = paginationParams(req.query);
  const { items, total } = await SupportService.listMine(req.auth, page, limit);
  res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
}));

router.get('/admin', requireAuth, requireRole(...staffRoles), asyncHandler(async (req, res) => {
  const { page, limit } = paginationParams(req.query);
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
  const { items, total } = await SupportService.listForAdmin(status, page, limit);
  res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
}));

router.get('/:id', requireAuth, validate(idSchema), asyncHandler(async (req, res) => {
  if (!req.auth) throw AppError.unauthorized();
  const ticket = await SupportService.getById(req.params.id, req.auth);
  res.status(200).json({ success: true, data: ticket });
}));

router.post('/:id/reply', requireAuth, validate(replySchema), asyncHandler(async (req, res) => {
  if (!req.auth) throw AppError.unauthorized();
  const ticket = await SupportService.reply(req.params.id, req.auth, req.body.message);
  res.status(200).json({ success: true, data: ticket });
}));

router.post('/:id/resolve', requireAuth, validate(idSchema), asyncHandler(async (req, res) => {
  if (!req.auth) throw AppError.unauthorized();
  const ticket = await SupportService.resolve(req.params.id, req.auth);
  res.status(200).json({ success: true, data: ticket });
}));

export default router;
