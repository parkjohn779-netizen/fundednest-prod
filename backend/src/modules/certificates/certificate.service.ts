import { Types } from 'mongoose';
import { Certificate } from '../../models/Certificate';
import { PayoutCertificate } from '../../models/PayoutCertificate';
import { PhaseClearanceCertificate } from '../../models/PhaseClearanceCertificate';
import { User } from '../../models/User';
import { IPayout, Payout } from '../../models/Payout';
import { ITradingAccount, TradingAccount } from '../../models/TradingAccount';
import { generateCertificateId, generatePhaseClearanceCertificateId, generatePayoutCertificateId } from '../../common/utils/generators';
import { logger } from '../../config/logger';
import { env } from '../../config/env';
import { AppError } from '../../common/errors/AppError';
import { EmailService } from '../notifications/email.service';
import { renderAccountStatusChangeEmail } from '../notifications/templates/accountStatusChange.template';
import { buildPhaseClearanceCertificatePdf, buildFundedCertificatePdf } from './certificatePdf';
import { AuditService } from '../audit/audit.service';

const CHALLENGE_TYPE_LABEL: Record<string, string> = {
  one_step: 'One Step',
  two_step: 'Two Step',
  instant_funding: 'Instant Funding',
};

function verifyUrlFor(certId: string): string {
  return `${env.CLIENT_URL}/verify/${encodeURIComponent(certId)}`;
}

/** "Jane D." - first name plus last-initial, precomputed once at issuance so the public verify page never needs to touch the User collection (no auth, no PII). */
function displayNameFor(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

export const CertificateService = {
  /**
   * Issues a certificate exactly once per account, called the moment an
   * account transitions to funded (ruleEngine.service.ts's
   * advanceAccountPhase). Idempotent by design - the accountId unique index
   * means a duplicate call (e.g. a retry) upserts the same document instead
   * of creating a second certificate.
   */
  async issueCertificateOnce(account: ITradingAccount): Promise<InstanceType<typeof Certificate> | null> {
    const existing = await Certificate.findOne({ accountId: account._id });
    if (existing) return existing;

    const user = await User.findById(account.userId).select('fullName');
    if (!user) {
      logger.error({ accountId: String(account._id) }, 'Cannot issue certificate - owning user not found');
      return null;
    }

    try {
      return await Certificate.create({
        certId: generateCertificateId(),
        accountId: account._id,
        userId: account.userId,
        traderDisplayName: displayNameFor(user.fullName),
        accountSize: account.accountSize,
        challengeType: account.challengeType,
        profitSplit: account.profitSplit,
        issuedAt: new Date(),
      });
    } catch (err) {
      // Duplicate-key race (accountId unique index) is expected and benign
      // if two concurrent calls both tried to issue at once - anything else
      // is a real failure worth logging.
      if (!(err instanceof Error) || !err.message.includes('E11000')) {
        logger.error({ err, accountId: String(account._id) }, 'Failed to issue certificate');
      }
      return Certificate.findOne({ accountId: account._id });
    }
  },

  /** Owner-only lookup - used by the dashboard to fetch the real certId for printing, replacing the old client-computed fake verification code. */
  async getForAccount(accountId: string) {
    return Certificate.findOne({ accountId }).lean();
  },

  /**
   * Issues a Phase Clearance certificate for an evaluation phase pass (e.g.
   * phase_1 -> phase_2 or phase_2 -> funded on a two_step account) -
   * distinct from issueCertificateOnce, which is the separate Funded
   * certificate for the final transition. Idempotent per (accountId,
   * phaseLabel) via the model's compound unique index, same pattern as
   * issueCertificateOnce. profitTargetPercent must be the target for the
   * phase actually being cleared (Phase 1 vs Phase 2 have different
   * targets) - the caller supplies it rather than this function assuming
   * one field on the ruleSet. clearedAt defaults to now but accepts an
   * explicit historical date for backfilling a phase that was actually
   * cleared before this certificate type existed.
   */
  async issuePhaseClearanceCertificate(
    account: ITradingAccount,
    phaseLabel: string,
    profitTargetPercent: number,
    clearedAt: Date = new Date(),
  ): Promise<InstanceType<typeof PhaseClearanceCertificate> | null> {
    const existing = await PhaseClearanceCertificate.findOne({ accountId: account._id, phaseLabel });
    if (existing) return existing;

    const user = await User.findById(account.userId).select('fullName');
    if (!user) {
      logger.error({ accountId: String(account._id) }, 'Cannot issue phase clearance certificate - owning user not found');
      return null;
    }

    try {
      return await PhaseClearanceCertificate.create({
        certId: generatePhaseClearanceCertificateId(),
        accountId: account._id,
        userId: account.userId,
        traderDisplayName: displayNameFor(user.fullName),
        phaseLabel,
        accountSize: account.accountSize,
        profitTargetPercent,
        dailyLossPercent: account.ruleSet.dailyLossPercent,
        clearedAt,
      });
    } catch (err) {
      if (!(err instanceof Error) || !err.message.includes('E11000')) {
        logger.error({ err, accountId: String(account._id) }, 'Failed to issue phase clearance certificate');
      }
      return PhaseClearanceCertificate.findOne({ accountId: account._id, phaseLabel });
    }
  },

  /**
   * Issues a real Payout certificate the moment a payout is marked paid
   * (payout.service.ts's markPaid). Idempotent via payoutId's unique+sparse
   * index. Defaults publiclyListed to false - see that field's comment on
   * the model for why emailing a trader their own certificate must not
   * imply consent to publish it.
   */
  async issuePayoutCertificate(
    payout: IPayout,
    account: ITradingAccount,
    user: { fullName: string; country?: string },
  ): Promise<InstanceType<typeof PayoutCertificate> | null> {
    const existing = await PayoutCertificate.findOne({ payoutId: payout._id });
    if (existing) return existing;

    try {
      return await PayoutCertificate.create({
        certId: generatePayoutCertificateId(),
        payoutId: payout._id,
        userId: payout.userId,
        tradingAccountId: payout.tradingAccountId,
        traderName: user.fullName,
        // `||` not `??` - a profile with country left blank at registration
        // stores it as '' (an optional trimmed string field, not unset), and
        // '' is not nullish, so `??` let it straight through to a `required`
        // schema field and threw a real ValidationError the first time this
        // ran against a real user who'd never filled it in.
        country: user.country || 'Unknown',
        accountSize: account.accountSize,
        payoutAmount: payout.requestedAmount,
        currency: 'USD',
        payoutDate: payout.paidAt ?? new Date(),
        profitSplit: payout.profitSplitPercent,
        paymentMethod: payout.payoutMethod ?? 'Bank Transfer',
        status: 'paid',
        publiclyListed: false,
      });
    } catch (err) {
      if (!(err instanceof Error) || !err.message.includes('E11000')) {
        logger.error({ err, payoutId: String(payout._id) }, 'Failed to issue payout certificate');
      }
      return PayoutCertificate.findOne({ payoutId: payout._id });
    }
  },

  /**
   * Public, unauthenticated lookup - callers get exactly what's safe to show
   * a stranger verifying a cert, nothing more. Checks both certificate
   * kinds sharing the same /verify/:certId URL space (funded-trader
   * certificates use a distinct FN-CERT-* id format so there's no
   * collision) and tags the result with `type` so the single verify page
   * can render either shape.
   */
  async verify(certId: string) {
    const cert = await Certificate.findOne({ certId, revoked: false }).lean();
    if (cert) {
      return {
        type: 'funded_trader' as const,
        certId: cert.certId,
        traderDisplayName: cert.traderDisplayName,
        accountSize: cert.accountSize,
        challengeType: cert.challengeType,
        profitSplit: cert.profitSplit,
        issuedAt: cert.issuedAt,
      };
    }

    // payoutId-gated: a payout certificate is only verifiable when it links
    // to a REAL Payout document. A batch of fabricated showcase
    // certificates (invented trader names, no payout behind them) was
    // seeded at some point and this endpoint dutifully "verified" them -
    // the single worst possible trust signal for a platform whose pitch is
    // that its proof is checkable. The gate makes that class of data
    // structurally unverifiable rather than relying on nobody seeding it
    // again.
    const payoutCert = await PayoutCertificate.findOne({ certId, payoutId: { $exists: true, $ne: null } }).lean();
    if (payoutCert) {
      return {
        type: 'payout' as const,
        certId: payoutCert.certId,
        // The full identity is only shown for traders who agreed to be listed.
        traderName: payoutCert.publiclyListed ? payoutCert.traderName : displayNameFor(payoutCert.traderName),
        country: payoutCert.publiclyListed ? payoutCert.country : undefined,
        accountSize: payoutCert.accountSize,
        payoutAmount: payoutCert.payoutAmount,
        currency: payoutCert.currency,
        payoutDate: payoutCert.payoutDate,
        profitSplit: payoutCert.profitSplit,
        paymentMethod: payoutCert.paymentMethod,
        status: payoutCert.status,
      };
    }

    const phaseCert = await PhaseClearanceCertificate.findOne({ certId }).lean();
    if (phaseCert) {
      return {
        type: 'phase_clearance' as const,
        certId: phaseCert.certId,
        traderDisplayName: phaseCert.traderDisplayName,
        phaseLabel: phaseCert.phaseLabel,
        accountSize: phaseCert.accountSize,
        profitTargetPercent: phaseCert.profitTargetPercent,
        dailyLossPercent: phaseCert.dailyLossPercent,
        clearedAt: phaseCert.clearedAt,
      };
    }

    return null;
  },

  // Public, unauthenticated feed of payout certificates for the marketing
  // site's payouts page. payoutId-gated for the same reason as the verify
  // lookup above: only certificates backed by a real Payout document are
  // ever shown publicly - fabricated showcase entries with no payout
  // behind them must be impossible to surface, not merely unlisted.
  // publiclyListed remains the per-certificate opt-in on top of that.
  async listPublicPayoutCertificates() {
    return PayoutCertificate.find({ status: 'paid', publiclyListed: true, payoutId: { $exists: true, $ne: null } })
      .sort({ payoutDate: -1 })
      .lean();
  },

  /**
   * Every payout certificate backed by a real payout, with its publication
   * state - the admin's working list for the public showcase.
   *
   * Certificates with no payoutId are excluded rather than shown as
   * "unpublished": they cannot be published by any code path, so listing
   * them would only offer the operator a control that silently does nothing.
   */
  async adminListPayoutCertificates() {
    return PayoutCertificate.find({ payoutId: { $exists: true, $ne: null } })
      .sort({ payoutDate: -1 })
      .populate('listedBy', 'fullName email')
      .lean();
  },

  /**
   * Publishes (or withdraws) one payout certificate on the public showcase.
   *
   * This is the missing half of the trust sweep. That sweep made fabricated
   * certificates impossible to surface, which was correct - but with
   * publiclyListed defaulting to false and no code path anywhere able to set
   * it true, REAL payouts were equally unsurfaceable, so the public showcase
   * was guaranteed to stay empty forever no matter how many traders were
   * genuinely paid. This restores the ability to show real proof without
   * reopening the door to invented proof:
   *
   *  - only a certificate backed by a real Payout document can be published;
   *  - publishing records who did it, when, and the consent reference, so
   *    "who said we could use this person's name" always has an answer.
   */
  async setPublicListing(
    certId: string,
    opts: { publiclyListed: boolean; consentReference?: string },
    admin: { id: string; role?: string },
  ) {
    const cert = await PayoutCertificate.findOne({ certId });
    if (!cert) throw new AppError('Certificate not found', 404);

    // Fail closed rather than silently no-op: a certificate with no payout
    // behind it is exactly what must never reach the public feed.
    if (!cert.payoutId) {
      throw new AppError('This certificate is not backed by a real payout and cannot be published', 422);
    }

    if (opts.publiclyListed) {
      const consent = opts.consentReference?.trim();
      if (!consent) {
        throw new AppError('A consent reference is required to publish a trader’s name publicly', 422);
      }
      cert.publiclyListed = true;
      cert.consentReference = consent;
      cert.listedAt = new Date();
      cert.listedBy = new Types.ObjectId(admin.id);
    } else {
      // Withdrawing keeps listedBy/consentReference as history - who
      // published it, and on what basis, stays answerable after removal.
      cert.publiclyListed = false;
    }

    await cert.save();

    await AuditService.log({
      actorId: admin.id,
      actorRole: admin.role,
      action: opts.publiclyListed ? 'payout_certificate.published' : 'payout_certificate.unpublished',
      targetType: 'PayoutCertificate',
      targetId: cert.certId,
      metadata: {
        payoutId: String(cert.payoutId),
        traderName: cert.traderName,
        payoutAmount: cert.payoutAmount,
        consentReference: cert.consentReference ?? null,
      },
    });

    return cert.toObject();
  },

  /**
   * Admin-only view of every certificate a user's accounts have (or should
   * have) earned - built to surface the exact gap that motivated it: a
   * phase clearance or payout that happened before the corresponding
   * certificate type existed in the app, so nothing was ever issued for it
   * and nothing would otherwise ever prompt an admin to notice. Reports
   * "expected" phase-clearance entries (Phase 1 for any account that's past
   * phase_1, Phase 2 for any two_step account that's past phase_2) even
   * when no certificate row exists yet, and separately reports paid payouts
   * with no matching PayoutCertificate - each carries accountId/payoutId so
   * the admin UI can offer a one-click "Issue" action per gap.
   */
  async listForUser(userId: string) {
    const accounts = await TradingAccount.find({ userId }).sort({ createdAt: 1 }).lean();
    const accountIds = accounts.map((a) => a._id);

    const [phaseClearanceCerts, fundedCerts, payouts, payoutCerts] = await Promise.all([
      PhaseClearanceCertificate.find({ accountId: { $in: accountIds } }).sort({ clearedAt: 1 }).lean(),
      Certificate.find({ accountId: { $in: accountIds } }).sort({ issuedAt: 1 }).lean(),
      Payout.find({ tradingAccountId: { $in: accountIds }, status: 'paid' }).sort({ paidAt: 1 }).lean(),
      PayoutCertificate.find({ tradingAccountId: { $in: accountIds } }).lean(),
    ]);

    const phaseCertKey = (accountId: unknown, phaseLabel: string) => `${accountId}:${phaseLabel}`;
    const existingPhaseCertKeys = new Set(phaseClearanceCerts.map((c) => phaseCertKey(c.accountId, c.phaseLabel)));
    const fundedCertAccountIds = new Set(fundedCerts.map((c) => String(c.accountId)));
    const payoutCertPayoutIds = new Set(payoutCerts.map((c) => String(c.payoutId)));

    const expectedPhaseClearances: Array<{ accountId: string; accountNumber: string; phaseLabel: string; issued: boolean }> = [];
    for (const account of accounts) {
      const pastPhase1 = account.phase === 'phase_2' || account.phase === 'funded';
      if (account.challengeType === 'two_step' && pastPhase1) {
        expectedPhaseClearances.push({
          accountId: String(account._id),
          accountNumber: account.accountNumber,
          phaseLabel: 'Phase 1 Clearance',
          issued: existingPhaseCertKeys.has(phaseCertKey(account._id, 'Phase 1 Clearance')),
        });
      }
      if (account.challengeType === 'two_step' && account.phase === 'funded') {
        expectedPhaseClearances.push({
          accountId: String(account._id),
          accountNumber: account.accountNumber,
          phaseLabel: 'Phase 2 Clearance',
          issued: existingPhaseCertKeys.has(phaseCertKey(account._id, 'Phase 2 Clearance')),
        });
      }
    }

    const expectedFundedCerts = accounts
      .filter((a) => a.phase === 'funded')
      .map((a) => ({ accountId: String(a._id), accountNumber: a.accountNumber, issued: fundedCertAccountIds.has(String(a._id)) }));

    const expectedPayoutCerts = payouts.map((p) => ({
      payoutId: String(p._id),
      accountId: String(p.tradingAccountId),
      amount: p.requestedAmount,
      paidAt: p.paidAt,
      issued: payoutCertPayoutIds.has(String(p._id)),
    }));

    return {
      accounts: accounts.map((a) => ({
        accountId: String(a._id),
        accountNumber: a.accountNumber,
        challengeType: a.challengeType,
        accountSize: a.accountSize,
        phase: a.phase,
        status: a.status,
      })),
      phaseClearanceCertificates: phaseClearanceCerts,
      fundedCertificates: fundedCerts,
      payoutCertificates: payoutCerts,
      expectedPhaseClearances,
      expectedFundedCerts,
      expectedPayoutCerts,
    };
  },

  /**
   * Admin-triggered backfill for a Phase Clearance certificate the trader
   * should already have but never received (see listForUser). Refuses to
   * issue for a phase the account hasn't actually reached, so this can't be
   * used to fabricate a clearance that didn't happen. clearedAt backdates
   * to the real transition when it's known (phaseStartedAt for Phase 1,
   * fundedAt for Phase 2) rather than stamping "now" on something that
   * happened days or weeks ago.
   */
  async adminIssuePhaseClearance(accountId: string, phaseLabel: 'Phase 1 Clearance' | 'Phase 2 Clearance') {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw AppError.notFound('Trading account not found');
    if (account.challengeType !== 'two_step') throw AppError.badRequest('Phase clearance certificates only apply to two_step accounts');

    const pastPhase1 = account.phase === 'phase_2' || account.phase === 'funded';
    if (phaseLabel === 'Phase 1 Clearance' && !pastPhase1) {
      throw AppError.badRequest('This account has not cleared Phase 1 yet');
    }
    if (phaseLabel === 'Phase 2 Clearance' && account.phase !== 'funded') {
      throw AppError.badRequest('This account has not cleared Phase 2 yet');
    }

    const profitTargetPercent = phaseLabel === 'Phase 1 Clearance' ? account.ruleSet.profitTargetPhase1 : account.ruleSet.profitTargetPhase2 ?? 0;
    const clearedAt = phaseLabel === 'Phase 1 Clearance' ? account.phaseStartedAt ?? new Date() : account.fundedAt ?? new Date();

    const cert = await this.issuePhaseClearanceCertificate(account, phaseLabel, profitTargetPercent, clearedAt);
    if (!cert) throw AppError.internal('Failed to issue phase clearance certificate');

    const user = await User.findById(account.userId).select('email fullName');
    if (user) {
      try {
        const pdf = await buildPhaseClearanceCertificatePdf({
          certId: cert.certId,
          traderName: cert.traderDisplayName,
          phaseLabel: cert.phaseLabel,
          accountSize: cert.accountSize,
          profitTargetPercent: cert.profitTargetPercent,
          dailyLossPercent: cert.dailyLossPercent,
          clearedAt: cert.clearedAt,
          verifyUrl: verifyUrlFor(cert.certId),
        });
        await EmailService.send({
          to: user.email,
          subject: `Your ${phaseLabel} certificate — ${account.accountNumber}`,
          html: renderAccountStatusChangeEmail('phase_passed', {
            accountNumber: account.accountNumber,
            traderName: user.fullName?.split(' ')[0],
          }),
          attachments: [
            { filename: `FundedNest-Phase-Clearance-Certificate-${account.accountNumber}.pdf`, contentBase64: pdf.toString('base64'), contentType: 'application/pdf' },
          ],
        });
      } catch (err) {
        logger.error({ err, accountId }, 'Failed to email backfilled phase clearance certificate');
      }
    }

    return cert;
  },

  /** Admin-triggered backfill for a Funded certificate - same reasoning as adminIssuePhaseClearance above. */
  async adminIssueFundedCertificate(accountId: string) {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw AppError.notFound('Trading account not found');
    if (account.phase !== 'funded') throw AppError.badRequest('This account is not funded yet');

    const cert = await this.issueCertificateOnce(account);
    if (!cert) throw AppError.internal('Failed to issue funded certificate');

    const user = await User.findById(account.userId).select('email fullName');
    if (user) {
      try {
        const pdf = await buildFundedCertificatePdf({
          certId: cert.certId,
          traderName: cert.traderDisplayName,
          accountSize: cert.accountSize,
          challengeTypeLabel: CHALLENGE_TYPE_LABEL[cert.challengeType] ?? cert.challengeType,
          profitSplitPercent: cert.profitSplit,
          issuedAt: cert.issuedAt,
          verifyUrl: verifyUrlFor(cert.certId),
        });
        await EmailService.send({
          to: user.email,
          subject: `Your Funded certificate — ${account.accountNumber}`,
          html: renderAccountStatusChangeEmail('funded', {
            accountNumber: account.accountNumber,
            traderName: user.fullName?.split(' ')[0],
          }),
          attachments: [
            { filename: `FundedNest-Funded-Certificate-${account.accountNumber}.pdf`, contentBase64: pdf.toString('base64'), contentType: 'application/pdf' },
          ],
        });
      } catch (err) {
        logger.error({ err, accountId }, 'Failed to email backfilled funded certificate');
      }
    }

    return cert;
  },
};
