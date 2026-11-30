import { Request, Response } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { PaymentsService } from './payments.service';
import { CouponService } from '../coupons/coupon.service';
import { AppError } from '../../common/errors/AppError';
import { paginationParams, paginatedResult } from '../../common/utils/pagination';

export const PaymentsController = {
  createCheckout: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const result = await PaymentsService.createCheckout({ ...req.body, userId: req.auth.sub });
    res.status(201).json({ success: true, data: result });
  }),

  stripeWebhook: asyncHandler(async (req: Request, res: Response) => {
    const signature = req.headers['stripe-signature'];
    if (typeof signature !== 'string') throw AppError.badRequest('Missing stripe-signature header');

    const result = await PaymentsService.handleStripeWebhook(req.body as Buffer, signature);
    res.status(200).json(result);
  }),

  razorpayWebhook: asyncHandler(async (req: Request, res: Response) => {
    const signature = req.headers['x-razorpay-signature'];
    if (typeof signature !== 'string') throw AppError.badRequest('Missing x-razorpay-signature header');

    const result = await PaymentsService.handleRazorpayWebhook(req.body as Buffer, signature);
    res.status(200).json(result);
  }),

  verifyRazorpayPayment: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const result = await PaymentsService.verifyAndFulfill(razorpay_order_id, razorpay_payment_id, razorpay_signature);
    res.status(200).json({ success: true, data: result });
  }),

  refund: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const payment = await PaymentsService.refundPayment(req.params.id, req.auth.sub, req.body.amount, req.body.reason);
    res.status(200).json({ success: true, data: payment });
  }),

  invoice: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const invoice = await PaymentsService.getInvoice(req.params.id, req.auth);
    res.status(200).json({ success: true, data: invoice });
  }),

  listMine: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const payments = await PaymentsService.listForUser(req.auth.sub);
    res.status(200).json({ success: true, data: payments });
  }),

  listAll: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = paginationParams(req.query);
    const { items, total } = await PaymentsService.listAll(page, limit);
    res.status(200).json({ success: true, data: paginatedResult(items, total, page, limit) });
  }),

  revenueStats: asyncHandler(async (_req: Request, res: Response) => {
    const stats = await PaymentsService.getRevenueStats();
    res.status(200).json({ success: true, data: stats });
  }),

  validateCoupon: asyncHandler(async (req: Request, res: Response) => {
    const result = await CouponService.previewDiscount(req.body.code, req.body.amount);
    res.status(200).json({ success: true, data: result });
  }),

  createCoupon: asyncHandler(async (req: Request, res: Response) => {
    const coupon = await CouponService.create({
      ...req.body,
      expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : undefined,
    });
    res.status(201).json({ success: true, data: coupon });
  }),

  listCoupons: asyncHandler(async (_req: Request, res: Response) => {
    const coupons = await CouponService.list();
    res.status(200).json({ success: true, data: coupons });
  }),

  setCouponActive: asyncHandler(async (req: Request, res: Response) => {
    const coupon = await CouponService.setActive(req.params.id, req.body.isActive);
    res.status(200).json({ success: true, data: coupon });
  }),
};
