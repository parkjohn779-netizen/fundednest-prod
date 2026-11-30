import { Types } from 'mongoose';
import { Payout } from '../../models/Payout';
import { TradingAccount, ITradingAccount } from '../../models/TradingAccount';
import { Position } from '../../models/Position';
import { Trade } from '../../models/Trade';
import { Payment } from '../../models/Payment';
import { RiskScore } from '../../models/RiskScore';
import { User } from '../../models/User';
import { AppError } from '../../common/errors/AppError';
import { LedgerService } from '../ledger/ledger.service';
import { dayKeyFromDate, hasMetMinimumTradingDays } from '../rule-engine/tradingDays.rules';
import { checkConsistencyRule } from '../rule-engine/consistency.rules';
import { getDailyProfits } from '../rule-engine/ruleEngine.service';
import { checkPayoutEligibility, computeAvailableProfit, computePayoutSplit, PAYOUT_RESERVE_PERCENT } from './payout.rules';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { EmailService, EmailAttachment } from '../notifications/email.service';
import { renderUserSecurityEmail } from '../notifications/templates/userSecurity.template';
import { renderPayoutStatusEmail, PayoutEmailStatus } from '../notifications/templates/payoutStatus.template';
import { emitToSocketBus } from '../../sockets/socketBus';
import { AuthPayload } from '../../common/types/express';
import { withKeyedMutex } from '../../common/utils/keyedMutex';
import { CertificateService } from '../certificates/certificate.service';
import { buildPayoutCertificatePdf } from '../certificates/certificatePdf';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

const RULE_SET_LABEL: Record<string, string> = {
  standard: 'Standard',
  aggressive: 'Aggressive',
  vip: 'VIP',
  custom: 'Custom',
};

const PAYOUT_METHOD_LABEL: Record<string, string> = {
  bank_transfer: 'Bank Transfer',
  crypto_wallet: 'Crypto Wallet',
};

async function notifyPayoutEmail(
  userId: Types.ObjectId,
  accountNumber: string,
  status: PayoutEmailStatus,
  amount: number,
  reason?: string,
  attachments?: EmailAttachment[],
) {
  const user = await User.findById(userId).select('email fullName');
  if (!user) return;
  await EmailService.send({
    to: user.email,
    subject:
      status === 'paid' ? `Payout sent — ${accountNumber}` : status === 'approved' ? `Payout approved — ${accountNumber}` : `Payout update — ${accountNumber}`,
    html: renderPayoutStatusEmail(status, { accountNumber, amount, reason, traderName: user.fullName?.split(' ')[0] }),
    attachments,
  });
}

/** "Aditi Sharma" -> "A. Sharma" - enough to feel real without exposing a full identity publicly. */
function maskName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0][0]}. ${parts[parts.length - 1]}`;
}

interface PopulatedPublicPayout {
  userId: { fullName: string; country?: string } | null;
  tradingAccountId: { accountSize: number } | null;
  traderShare: number;
  paidAt?: Date;
}

/** Paid out but still sitting in the balance. Payouts debited on payment are already gone from it, and subtracting them again would count them twice. */
async function getUndebitedPaidOut(accountId: string): Promise<number> {
  const paidPayouts = await Payout.find({ tradingAccountId: accountId, status: 'paid', balanceDebited: { $ne: true } });
  return paidPayouts.reduce((sum, p) => sum + p.requestedAmount, 0);
}

/** The published gates that come before a payout can be requested, as a trader-readable reason. */
async function findRequestBlocker(account: ITradingAccount, requestedAmount?: number): Promise<string | null> {
  const owner = await User.findById(account.userId).select('isEmailVerified kycStatus');
  if (!owner?.isEmailVerified) return 'Verify your email address before requesting a payout';
  if (owner.kycStatus !== 'approved') return 'Verify your identity before requesting a payout';

  if (await Position.exists({ tradingAccountId: account._id, status: 'open' })) {
    return 'Close your open positions before requesting a payout';
  }
  const trades = await Trade.find({ tradingAccountId: account._id, action: 'open', createdAt: { $gte: account.phaseStartedAt } })
    .select('createdAt')
    .lean();
  const dayKeys = trades.map((t) => dayKeyFromDate(t.createdAt));
  if (!hasMetMinimumTradingDays(dayKeys, account.ruleSet.minTradingDays)) {
    return `A minimum of ${account.ruleSet.minTradingDays} trading days is required before requesting a payout`;
  }

  const { payoutMinAmount, payoutIntervalDays, payoutConsistencyPercent } = account.ruleSet;
  if (payoutMinAmount && requestedAmount !== undefined && requestedAmount < payoutMinAmount) {
    return `The minimum payout is $${payoutMinAmount}`;
  }
  if (payoutIntervalDays && account.lastPayoutAt) {
    const nextAllowed = new Date(account.lastPayoutAt.getTime() + payoutIntervalDays * 24 * 60 * 60 * 1000);
    if (nextAllowed > new Date()) return `Payouts are ${payoutIntervalDays} days apart - your next one can be requested from ${nextAllowed.toISOString().slice(0, 10)}`;
  }
  if (payoutConsistencyPercent) {
    // Measured over the profit being paid out: everything since the last payout.
    const since = account.lastPayoutAt ?? account.phaseStartedAt;
    const consistency = checkConsistencyRule(await getDailyProfits(String(account._id), since), payoutConsistencyPercent);
    if (consistency.notYetAssessable) {
      return `Payouts need at least ${consistency.daysNeededForCompliance} profitable days, so no single day exceeds ${payoutConsistencyPercent}% of the profit`;
    }
    if (consistency.violated) {
      return `Your best day is ${consistency.bestDayShare.toFixed(1)}% of the profit since your last payout; the limit is ${payoutConsistencyPercent}%`;
    }
  }
  return null;
}

/** Checked at approval and again at payment: anything can change in between, and paying is the last point it can be stopped. */
async function assertPayable(account: ITradingAccount, userId: unknown, actorRole: string | undefined, payoutId: string): Promise<void> {
  if (account.status !== 'active') throw AppError.badRequest(`Account is ${account.status} - this payout can't proceed`);

  const user = await User.findById(userId).select('status');
  if (user?.status !== 'active') throw AppError.badRequest('Trader is not active - this payout can\'t proceed');

  const originId = account.originAccountId ?? account._id;
  const lineage = await TradingAccount.find({ $or: [{ _id: originId }, { originAccountId: originId }] }).select('_id');
  const reversed = await Payment.exists({
    tradingAccountId: { $in: lineage.map((a) => a._id) },
    purpose: 'challenge_purchase',
    $or: [{ status: 'refunded' }, { disputedAt: { $exists: true } }],
  });
  if (reversed) throw AppError.badRequest('The purchase behind this account was refunded or disputed - this payout can\'t proceed');

  // Staff can act on a high score, but only a super admin, and it is audited.
  const risk = await RiskScore.findOne({ userId }).select('level score');
  if (risk && (risk.level === 'high' || risk.level === 'critical')) {
    if (actorRole !== 'super_admin') {
      throw AppError.forbidden(`Trader has a ${risk.level} fraud risk score - a super admin must decide this payout`);
    }
    await AuditService.log({
      actorRole: 'super_admin',
      action: 'payouts.risk_hold_overridden',
      targetType: 'Payout',
      targetId: payoutId,
      metadata: { level: risk.level, score: risk.score },
    });
  }
}

export const PayoutService = {
  async getEligibility(accountId: string) {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw AppError.notFound('Trading account not found');

    const totalPaidOut = await getUndebitedPaidOut(accountId);
    const availableProfit = computeAvailableProfit(account.balance, account.initialBalance, totalPaidOut);
    const blocker = await findRequestBlocker(account);

    return {
      eligible: account.payoutEligible && account.phase === 'funded' && account.status === 'active' && !blocker,
      blockedReason: blocker,
      availableProfit,
      reservePercent: PAYOUT_RESERVE_PERCENT,
      reserveAmount: Number((account.initialBalance * (PAYOUT_RESERVE_PERCENT / 100)).toFixed(2)),
    };
  },

  async requestPayout(accountId: string, requestedAmount: number, payoutMethod: string, payoutDestination: string, auth: AuthPayload) {
    // Serialized per account: the exists() check below is a classic
    // check-then-act - two concurrent requests each within availableProfit
    // could both pass it and both be created, summing beyond the account's
    // actual available profit. markPaid's own re-check is the final money
    // backstop; this closes the common double-submit/two-tabs case.
    return withKeyedMutex(`requestPayout:${accountId}`, async () => {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw AppError.notFound('Trading account not found');
    // Owner only, staff included: a payout carries a destination, so a staff
    // request would be a way to send a trader's profit anywhere.
    if (String(account.userId) !== auth.sub) throw AppError.notFound('Trading account not found');

    const totalPaidOut = await getUndebitedPaidOut(accountId);
    const availableProfit = computeAvailableProfit(account.balance, account.initialBalance, totalPaidOut);

    const eligibility = checkPayoutEligibility(account.status, account.phase, account.payoutEligible, requestedAmount, availableProfit);
    if (!eligibility.eligible) throw AppError.badRequest(eligibility.reason ?? 'Not eligible for payout');

    const blocker = await findRequestBlocker(account, requestedAmount);
    if (blocker) throw AppError.badRequest(blocker);

    if (await Payout.exists({ tradingAccountId: accountId, status: { $in: ['requested', 'under_review', 'approved'] } })) {
      throw AppError.badRequest('An open payout request already exists for this account');
    }

    const split = computePayoutSplit(requestedAmount, account.profitSplit);

    const lastPaid = await Payout.findOne({ userId: account.userId, status: 'paid', payoutDestination: { $exists: true } })
      .sort({ paidAt: -1 })
      .select('payoutDestination');
    const destinationChanged = Boolean(lastPaid && lastPaid.payoutDestination !== payoutDestination);

    const payout = await Payout.create({
      userId: account.userId,
      tradingAccountId: account._id,
      requestedAmount,
      profitSplitPercent: account.profitSplit,
      traderShare: split.traderShare,
      firmShare: split.firmShare,
      equityAtRequest: account.equity,
      status: 'requested',
      payoutMethod,
      payoutDestination,
      destinationChanged,
    });

    await AuditService.log({
      actorId: String(account.userId),
      action: 'payouts.requested',
      targetType: 'Payout',
      targetId: String(payout._id),
      metadata: { requestedAmount, availableProfit, destinationChanged },
    });

    await NotificationService.create({
      userId: String(account.userId),
      audience: 'admin',
      category: 'payout_update',
      title: 'New payout request',
      message: `A payout of ${requestedAmount} has been requested for account ${account.accountNumber}.${destinationChanged ? ' The destination differs from their last paid payout - verify it.' : ''}`,
      link: `/admin/payouts?payoutId=${payout._id}`,
    });

    await NotificationService.create({
      userId: String(account.userId),
      audience: 'trader',
      category: 'payout_update',
      title: 'Payout request received',
      message: `Your payout request of ${requestedAmount} for account ${account.accountNumber} has been submitted for review.`,
    });
    await notifyPayoutEmail(account.userId, account.accountNumber, 'requested', requestedAmount);

    // The trader's chance to catch a takeover, while the payout can still be stopped.
    if (destinationChanged) {
      const owner = await User.findById(account.userId).select('email fullName');
      if (owner) {
        await EmailService.send({
          to: owner.email,
          subject: 'New payout destination on your account',
          html: renderUserSecurityEmail('payout_destination_changed', { traderName: owner.fullName?.split(' ')[0] }),
        });
      }
    }

    return payout;
    });
  },

  async review(payoutId: string, adminId: string, decision: 'approved' | 'rejected', notes?: string, actorRole?: string) {
    if (decision === 'approved') {
      const pending = await Payout.findById(payoutId);
      if (!pending) throw AppError.notFound('Payout not found');
      const account = await TradingAccount.findById(pending.tradingAccountId);
      if (!account) throw AppError.notFound('Trading account not found');
      await assertPayable(account, pending.userId, actorRole, payoutId);
    }

    // Atomic status CAS: two admins reviewing the same payout concurrently
    // must not both "win" and double-send decision notifications/emails.
    const payout = await Payout.findOneAndUpdate(
      { _id: payoutId, status: { $in: ['requested', 'under_review'] } },
      {
        $set: {
          status: decision,
          reviewedBy: new Types.ObjectId(adminId),
          reviewNotes: notes,
          ...(decision === 'rejected' ? { rejectionReason: notes } : {}),
        },
      },
      { new: true },
    );
    if (!payout) {
      if (await Payout.exists({ _id: payoutId })) throw AppError.badRequest('Payout has already been finalized');
      throw AppError.notFound('Payout not found');
    }

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: `payouts.${decision}`,
      targetType: 'Payout',
      targetId: payoutId,
      metadata: { notes },
    });

    await NotificationService.create({
      userId: String(payout.userId),
      audience: 'trader',
      category: 'payout_update',
      title: `Payout ${decision}`,
      message: `Your payout request has been ${decision}${notes ? `: ${notes}` : ''}.`,
    });

    if (decision === 'approved' || decision === 'rejected') {
      const account = await TradingAccount.findById(payout.tradingAccountId).select('accountNumber');
      if (account) await notifyPayoutEmail(payout.userId, account.accountNumber, decision, payout.requestedAmount, notes);
    }

    return payout;
  },

  async markPaid(payoutId: string, adminId: string, paymentReference: string, actorRole?: string) {
    const pending = await Payout.findById(payoutId);
    if (!pending) throw AppError.notFound('Payout not found');
    if (pending.status !== 'approved') throw AppError.badRequest('Only approved payouts can be marked paid');

    if (String(pending.userId) === adminId) throw AppError.forbidden('Staff cannot pay out their own account');
    if (env.PAYOUT_ALLOW_SINGLE_OPERATOR !== 'true' && pending.reviewedBy && String(pending.reviewedBy) === adminId) {
      throw AppError.forbidden('The person who approved a payout cannot also mark it paid');
    }

    // Final money gate: re-verify the amount still fits within the
    // account's available profit at the moment of payment. If a duplicate
    // request ever slipped past the request-time checks (or the balance
    // has since dropped below what this payout assumed), this is the last
    // point where an over-payout can be stopped - after this, the money is
    // considered sent.
    const account = await TradingAccount.findById(pending.tradingAccountId);
    if (!account) throw AppError.notFound('Trading account not found');
    await assertPayable(account, pending.userId, actorRole, payoutId);
    const totalPaidOut = await getUndebitedPaidOut(String(pending.tradingAccountId));
    const availableProfit = computeAvailableProfit(account.balance, account.initialBalance, totalPaidOut);
    if (pending.requestedAmount > availableProfit) {
      throw AppError.badRequest(
        `Payout of ${pending.requestedAmount} no longer fits the account's available profit (${availableProfit.toFixed(2)}) - re-review before paying`,
      );
    }

    // Atomic approved->paid CAS: a double-click on "mark paid" must not
    // run the paid-side effects (notifications, email, lastPayoutAt) twice.
    const payout = await Payout.findOneAndUpdate(
      { _id: payoutId, status: 'approved' },
      { $set: { status: 'paid', paidAt: new Date(), paymentReference } },
      { new: true },
    );
    if (!payout) throw AppError.badRequest('Only approved payouts can be marked paid');

    // Paid profit leaves the balance, as published. Every baseline moves with
    // it so that taking a payout never reads as a loss: without this a payout
    // would count against the daily loss limit and could breach the account.
    // Until balanceDebited lands, available profit still subtracts this
    // payout, so a crash in between can only understate it.
    const debit = -payout.requestedAmount;
    const debited = await TradingAccount.findByIdAndUpdate(
      payout.tradingAccountId,
      {
        $set: { lastPayoutAt: new Date() },
        $inc: {
          balance: debit,
          equity: debit,
          highestEquity: debit,
          dayStartEquity: debit,
          ...(account.scalingCycleStartBalance !== undefined ? { scalingCycleStartBalance: debit } : {}),
        },
      },
      { new: true },
    );
    if (debited) {
      await Payout.updateOne({ _id: payout._id }, { $set: { balanceDebited: true } });
      await LedgerService.record({
        tradingAccountId: debited._id,
        type: 'PAYOUT_DEBIT',
        amount: debit,
        balanceAfter: debited.balance,
        referenceType: 'Payout',
        referenceId: String(payout._id),
        description: `Payout ${paymentReference}`,
        createdBy: adminId,
      });
    }

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'payouts.paid',
      targetType: 'Payout',
      targetId: payoutId,
      metadata: { amount: payout.requestedAmount, paymentReference },
    });

    await NotificationService.create({
      userId: String(payout.userId),
      audience: 'trader',
      category: 'payout_update',
      title: 'Payout completed',
      message: `Your payout of ${payout.requestedAmount} has been paid out.`,
    });

    let payoutAttachments: EmailAttachment[] | undefined;
    const user = await User.findById(payout.userId).select('fullName country');
    if (user) {
      const payoutCert = await CertificateService.issuePayoutCertificate(payout, account, { fullName: user.fullName, country: user.country });
      if (payoutCert) {
        try {
          const pdf = await buildPayoutCertificatePdf({
            certId: payoutCert.certId,
            traderName: payoutCert.traderName,
            accountSize: payoutCert.accountSize,
            accountType: RULE_SET_LABEL[account.ruleSetKey] ?? account.ruleSetKey,
            payoutAmount: payoutCert.payoutAmount,
            currency: payoutCert.currency,
            profitSplitPercent: payoutCert.profitSplit,
            payoutDate: payoutCert.payoutDate,
            paymentMethod: PAYOUT_METHOD_LABEL[payoutCert.paymentMethod] ?? payoutCert.paymentMethod,
            verifyUrl: `${env.CLIENT_URL}/verify/${encodeURIComponent(payoutCert.certId)}`,
          });
          payoutAttachments = [
            { filename: `FundedNest-Payout-Certificate-${account.accountNumber}.pdf`, contentBase64: pdf.toString('base64'), contentType: 'application/pdf' },
          ];
        } catch (err) {
          logger.error({ err, payoutId }, 'Failed to build payout certificate PDF for email attachment');
        }
      }
    }

    await notifyPayoutEmail(payout.userId, account.accountNumber, 'paid', payout.requestedAmount, undefined, payoutAttachments);

    emitToSocketBus('admin:payout_alert', { payoutId, status: 'paid' });

    return payout;
  },

  async listForUser(userId: string, page = 1, limit = 20) {
    const query = { userId };
    const [items, total] = await Promise.all([
      Payout.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Payout.countDocuments(query),
    ]);
    return { items, total };
  },

  /** Public, unauthenticated feed of real paid payouts for the marketing site - identity is masked to initials. */
  async listPublic(limit = 50) {
    const payouts = (await Payout.find({ status: 'paid' })
      .sort({ paidAt: -1 })
      .limit(limit)
      .populate('userId', 'fullName country')
      .populate('tradingAccountId', 'accountSize')
      .lean()) as unknown as PopulatedPublicPayout[];

    return payouts
      .filter((p) => p.userId && p.tradingAccountId)
      .map((p) => ({
        initials: maskName(p.userId!.fullName),
        country: p.userId!.country,
        accountSize: p.tradingAccountId!.accountSize,
        amount: p.traderShare,
        paidAt: p.paidAt,
      }));
  },

  async listForAdmin(status?: string, page = 1, limit = 20) {
    const query = typeof status === 'string' && status ? { status } : {};
    const [items, total] = await Promise.all([
      Payout.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('userId', 'fullName email')
        .populate('tradingAccountId', 'accountNumber'),
      Payout.countDocuments(query),
    ]);
    return { items, total };
  },

  /**
   * Admin-triggered backfill for a Payout certificate a paid payout should
   * already have but never received (e.g. a payout marked paid before
   * issuePayoutCertificate was wired into markPaid above). Same PDF/email
   * treatment as markPaid's own inline block, just reachable independently
   * for a payout that's already paid rather than as part of paying it.
   */
  /**
   * Records a payout that was genuinely sent to a trader outside the app -
   * before the payout workflow existed, or by direct transfer - so it
   * appears in the ledger, counts against the account's remaining
   * withdrawable profit, and earns a real verifiable certificate.
   *
   * This exists because the alternative people reach for is seeding
   * "showcase" records with no payment behind them, which is exactly what
   * the trust audit found in production. The guards below are what make
   * this a record of something real rather than a way to assert one:
   *
   *  - the account and user must actually exist (no invented recipients);
   *  - a real-world payment reference is mandatory and unique, so the same
   *    transfer cannot be recorded twice and every row points at something
   *    checkable against a bank or chain;
   *  - the paid date must be in the past and not precede the account;
   *  - the whole thing is audit-logged against the admin who did it.
   *
   * Deliberately does NOT email the trader. markPaid emails "your payout
   * has been paid", which is false and confusing for a transfer that
   * settled weeks or months ago. The certificate is issued silently and can
   * be sent deliberately afterwards.
   */
  async recordHistoricalPayout(
    input: {
      tradingAccountId: string;
      requestedAmount: number;
      paidAt: string | Date;
      payoutMethod: string;
      paymentReference: string;
      profitSplitPercent?: number;
      notes?: string;
    },
    admin: { id: string; role?: string },
  ) {
    const account = await TradingAccount.findById(input.tradingAccountId);
    if (!account) throw AppError.notFound('Trading account not found');

    const user = await User.findById(account.userId).select('fullName country createdAt');
    if (!user) throw AppError.notFound('The account owner no longer exists');

    if (!(input.requestedAmount > 0)) throw AppError.badRequest('Payout amount must be greater than zero');

    const paidAt = new Date(input.paidAt);
    if (Number.isNaN(paidAt.getTime())) throw AppError.badRequest('Paid date is not a valid date');
    if (paidAt.getTime() > Date.now()) throw AppError.badRequest('A historical payout cannot be dated in the future');
    // Anchored to the TRADER, not the account. Passing a phase provisions a
    // brand-new account record (see the fresh-account lifecycle), so a
    // genuine payout can easily predate the account row that exists today -
    // anchoring here would reject exactly the real backfills this is for.
    // Registration is the true earliest moment a payout to this person
    // could have happened.
    if (user.createdAt && paidAt.getTime() < new Date(user.createdAt).getTime()) {
      throw AppError.badRequest('Paid date is before this trader registered');
    }

    const paymentReference = input.paymentReference.trim();
    if (paymentReference.length < 4) {
      throw AppError.badRequest('A real payment reference (bank UTR, UPI ref, or crypto txid) is required');
    }
    if (await Payout.exists({ origin: 'historical_backfill', paymentReference })) {
      throw AppError.badRequest(`A payout with reference "${paymentReference}" has already been recorded`);
    }

    const profitSplitPercent = input.profitSplitPercent ?? account.profitSplit;
    const { traderShare, firmShare } = computePayoutSplit(input.requestedAmount, profitSplitPercent);

    // Recorded, not enforced: for a transfer that already settled, today's
    // balance is not the basis it was paid against, so blocking on it would
    // make this useless for the accounts that most need it. Surfacing it
    // keeps an unusually large backfill visible instead of silent.
    const totalPaidOut = await getUndebitedPaidOut(String(account._id));
    const availableProfit = computeAvailableProfit(account.balance, account.initialBalance, totalPaidOut);
    const exceedsAvailableProfit = input.requestedAmount > availableProfit;

    const payout = await Payout.create({
      userId: account.userId,
      tradingAccountId: account._id,
      requestedAmount: input.requestedAmount,
      profitSplitPercent,
      traderShare,
      firmShare,
      equityAtRequest: account.balance,
      status: 'paid',
      payoutMethod: input.payoutMethod,
      paidAt,
      origin: 'historical_backfill',
      paymentReference,
      recordedBy: new Types.ObjectId(admin.id),
      reviewNotes: input.notes,
    });

    await AuditService.log({
      actorId: admin.id,
      actorRole: admin.role,
      action: 'payouts.historical_recorded',
      targetType: 'Payout',
      targetId: String(payout._id),
      metadata: {
        accountNumber: account.accountNumber,
        amount: input.requestedAmount,
        traderShare,
        paidAt: paidAt.toISOString(),
        paymentReference,
        exceedsAvailableProfit,
        availableProfitAtRecording: Number(availableProfit.toFixed(2)),
      },
    });

    const certificate = await CertificateService.issuePayoutCertificate(payout, account, {
      fullName: user.fullName,
      country: user.country,
    });

    return { payout: payout.toObject(), certificate, exceedsAvailableProfit, availableProfit };
  },

  async adminIssuePayoutCertificate(payoutId: string) {
    const payout = await Payout.findById(payoutId);
    if (!payout) throw AppError.notFound('Payout not found');
    if (payout.status !== 'paid') throw AppError.badRequest('This payout has not been paid yet');

    const account = await TradingAccount.findById(payout.tradingAccountId);
    if (!account) throw AppError.notFound('Trading account not found');

    const user = await User.findById(payout.userId).select('email fullName country');
    if (!user) throw AppError.notFound('User not found');

    const payoutCert = await CertificateService.issuePayoutCertificate(payout, account, { fullName: user.fullName, country: user.country });
    if (!payoutCert) throw AppError.internal('Failed to issue payout certificate');

    try {
      const pdf = await buildPayoutCertificatePdf({
        certId: payoutCert.certId,
        traderName: payoutCert.traderName,
        accountSize: payoutCert.accountSize,
        accountType: RULE_SET_LABEL[account.ruleSetKey] ?? account.ruleSetKey,
        payoutAmount: payoutCert.payoutAmount,
        currency: payoutCert.currency,
        profitSplitPercent: payoutCert.profitSplit,
        payoutDate: payoutCert.payoutDate,
        paymentMethod: PAYOUT_METHOD_LABEL[payoutCert.paymentMethod] ?? payoutCert.paymentMethod,
        verifyUrl: `${env.CLIENT_URL}/verify/${encodeURIComponent(payoutCert.certId)}`,
      });
      await notifyPayoutEmail(payout.userId, account.accountNumber, 'paid', payout.requestedAmount, undefined, [
        { filename: `FundedNest-Payout-Certificate-${account.accountNumber}.pdf`, contentBase64: pdf.toString('base64'), contentType: 'application/pdf' },
      ]);
    } catch (err) {
      logger.error({ err, payoutId }, 'Failed to email backfilled payout certificate');
    }

    return payoutCert;
  },
};
