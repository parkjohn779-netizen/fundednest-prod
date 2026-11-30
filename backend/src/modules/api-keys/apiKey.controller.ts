import { Request, Response } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { ApiKeyService } from './apiKey.service';
import { AppError } from '../../common/errors/AppError';

export const ApiKeyController = {
  create: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await ApiKeyService.create(req.auth.sub, req.body.label);
    res.status(201).json({ success: true, data: result });
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const keys = await ApiKeyService.listForUser(req.auth.sub);
    res.status(200).json({ success: true, data: keys });
  }),

  revoke: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const key = await ApiKeyService.revoke(req.params.id, req.auth.sub);
    res.status(200).json({ success: true, data: key });
  }),

  setWebhook: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await ApiKeyService.setWebhook(req.params.id, req.auth.sub, req.body.webhookUrl ?? null);
    res.status(200).json({ success: true, data: result });
  }),
};
