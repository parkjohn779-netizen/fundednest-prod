import { Request, Response } from 'express';
import QRCode from 'qrcode';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { CertificateService } from './certificate.service';
import { PayoutService } from '../payouts/payout.service';
import { env } from '../../config/env';
import { AppError } from '../../common/errors/AppError';

export const CertificateController = {
  verify: asyncHandler(async (req: Request, res: Response) => {
    const result = await CertificateService.verify(req.params.certId);
    if (!result) {
      res.status(404).json({ valid: false });
      return;
    }
    res.status(200).json({ valid: true, ...result });
  }),

  getForAccount: asyncHandler(async (req: Request, res: Response) => {
    const cert = await CertificateService.getForAccount(req.params.accountId);
    res.status(200).json({ success: true, data: cert });
  }),

  listPublicPayoutCertificates: asyncHandler(async (_req: Request, res: Response) => {
    const certs = await CertificateService.listPublicPayoutCertificates();
    res.status(200).json({ success: true, data: certs });
  }),

  /**
   * A QR image encoding this cert's own verify URL, generated on request
   * rather than stored - the URL is fully derived from certId + CLIENT_URL,
   * so there's nothing to keep in sync if the domain ever changes, and nothing
   * pre-baked that could point at a stale environment.
   */
  qrCode: asyncHandler(async (req: Request, res: Response) => {
    const verifyUrl = `${env.CLIENT_URL}/verify/${encodeURIComponent(req.params.certId)}`;
    const png = await QRCode.toBuffer(verifyUrl, { type: 'png', width: 300, margin: 1 });
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=86400, immutable');
    res.send(png);
  }),

  // Admin-only from here down - powers the "Certificates" tab on a trader's
  // admin detail view (every certificate their accounts have or should
  // have earned, plus a one-click way to issue whatever's missing).
  adminListForUser: asyncHandler(async (req: Request, res: Response) => {
    const data = await CertificateService.listForUser(req.params.userId);
    res.status(200).json({ success: true, data });
  }),

  adminIssuePhaseClearance: asyncHandler(async (req: Request, res: Response) => {
    const cert = await CertificateService.adminIssuePhaseClearance(req.params.accountId, req.body.phaseLabel);
    res.status(200).json({ success: true, data: cert });
  }),

  adminIssueFunded: asyncHandler(async (req: Request, res: Response) => {
    const cert = await CertificateService.adminIssueFundedCertificate(req.params.accountId);
    res.status(200).json({ success: true, data: cert });
  }),

  adminIssuePayout: asyncHandler(async (req: Request, res: Response) => {
    const cert = await PayoutService.adminIssuePayoutCertificate(req.params.payoutId);
    res.status(200).json({ success: true, data: cert });
  }),

  adminListPayoutCertificates: asyncHandler(async (_req: Request, res: Response) => {
    res.status(200).json({ success: true, data: await CertificateService.adminListPayoutCertificates() });
  }),

  adminSetPayoutCertificateListing: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const auth = req.auth;
    const cert = await CertificateService.setPublicListing(
      req.params.certId,
      { publiclyListed: req.body.publiclyListed, consentReference: req.body.consentReference },
      { id: auth.sub, role: auth.role },
    );
    res.status(200).json({ success: true, data: cert });
  }),
};
