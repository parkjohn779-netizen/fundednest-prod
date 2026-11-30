import { Request, Response } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { ExecutionService } from './execution.service';
import { AppError } from '../../common/errors/AppError';
import { tradesToCsv } from './tradeStatement';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';

export const TradingController = {
  placeOrder: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const position = await ExecutionService.placeOrder(req.body, { ip: req.clientIp, deviceFingerprint: req.deviceFingerprint }, req.auth);
    res.status(201).json({ success: true, data: position });
  }),

  closePosition: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const position = await ExecutionService.closePosition(req.params.positionId, 'manual', req.auth, req.body?.lotSize);
    res.status(200).json({ success: true, data: position });
  }),

  modifyPosition: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const position = await ExecutionService.modifyPosition(req.params.positionId, req.body, req.auth);
    res.status(200).json({ success: true, data: position });
  }),

  cancelOrder: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const position = await ExecutionService.cancelPendingOrder(req.params.positionId, req.auth);
    res.status(200).json({ success: true, data: position });
  }),

  openPositions: asyncHandler(async (req: Request, res: Response) => {
    const positions = await ExecutionService.getOpenPositions(req.params.accountId);
    res.status(200).json({ success: true, data: positions });
  }),

  pendingOrders: asyncHandler(async (req: Request, res: Response) => {
    const orders = await ExecutionService.getPendingOrders(req.params.accountId);
    res.status(200).json({ success: true, data: orders });
  }),

  history: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = paginationParams(req.query);
    const { items, total } = await ExecutionService.getTradeHistory(req.params.accountId, page, limit);
    res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
  }),

  equityHistory: asyncHandler(async (req: Request, res: Response) => {
    const snapshots = await ExecutionService.getEquityHistory(req.params.accountId);
    res.status(200).json({ success: true, data: snapshots });
  }),

  statement: asyncHandler(async (req: Request, res: Response) => {
    const { items: trades } = await ExecutionService.getTradeHistory(req.params.accountId, 1, 10_000);
    const csv = tradesToCsv(trades);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="trade-statement-${req.params.accountId}.csv"`);
    res.status(200).send(csv);
  }),
};
