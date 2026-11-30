import { Request, Response } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';
import { ContactService } from './contact.service';

export const ContactController = {
  submit: asyncHandler(async (req: Request, res: Response) => {
    await ContactService.submit(req.body);
    res.status(201).json({ success: true });
  }),

  listForAdmin: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = paginationParams(req.query);
    const { items, total } = await ContactService.listForAdmin(page, limit);
    res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
  }),

  markRead: asyncHandler(async (req: Request, res: Response) => {
    const message = await ContactService.markRead(req.params.id);
    res.status(200).json({ success: true, data: message });
  }),
};
