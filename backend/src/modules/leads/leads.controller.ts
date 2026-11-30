import { Request, Response } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { LeadsService } from './leads.service';

export const LeadsController = {
  submitAdLead: asyncHandler(async (req: Request, res: Response) => {
    await LeadsService.submitAdLead(req.body);
    res.status(201).json({ success: true });
  }),
};
