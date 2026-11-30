import { Referral } from '../../models/Referral';
import { User } from '../../models/User';
import { Payment } from '../../models/Payment';
import { NotificationService } from '../notifications/notification.service';
import { EmailService } from '../notifications/email.service';
import { renderReferralEmail } from '../notifications/templates/referral.template';
import { AuditService } from '../audit/audit.service';
import { logger } from '../../config/logger';
import { AppError } from '../../common/errors/AppError';
import { usd } from '../../common/utils/format';

async function notifyReferralEmail(userId: unknown, kind: 'qualified' | 'paid', amount: number) {
  const user = await User.findById(userId).select('email fullName');
  if (!user) return;
  await EmailService.send({
    to: user.email,
    subject: kind === 'paid' ? 'Referral reward paid' : 'Referral reward earned',
    html: renderReferralEmail(kind, { amount, traderName: user.fullName?.split(' ')[0] }),
  });
}

/** Flat cash reward per qualifying referral, credited when the referred trader's first challenge purchase succeeds. */
export const REFERRAL_REWARD_USD = 10;

export const ReferralService = {
  async findReferrerByCode(code: string) {
    if (!code) return null;
    return User.findOne({ referralCode: code.trim().toUpperCase() }).select('_id');
  },

  /** Called right after a new user is created with a referral code in the signup payload. */
  async recordSignup(referredUserId: string, referrerId: string) {
    if (String(referredUserId) === String(referrerId)) return; // no self-referral
    await Referral.create({ referrerId, referredUserId, status: 'pending', rewardAmount: REFERRAL_REWARD_USD });
  },

  /**
   * Called on every successful challenge_purchase payment. Only the
   * referred trader's FIRST successful challenge purchase qualifies the
   * reward - otherwise repurchases (resets, new challenges) would pay out
   * the referrer indefinitely for one signup.
   */
  async qualifyIfFirstPurchase(userId: string) {
    // >= 1, not === 1, combined with the atomic status:'pending' CAS below:
    // two challenge_purchase payments for the same referred user succeeding
    // close together (two Stripe webhooks landing concurrently, or a $0-
    // coupon purchase racing a webhook) previously both read count===2
    // (each successful payment, including the one that triggered this exact
    // call, counts itself) and both returned early - the referral stayed
    // 'pending' forever and the referrer was never paid, silently.
    const priorSuccessfulPurchases = await Payment.countDocuments({
      userId,
      purpose: 'challenge_purchase',
      status: 'succeeded',
      // A fully discounted purchase is not a sale - without this one free
      // coupon would be enough to earn a referral reward.
      amount: { $gt: 0 },
    });
    if (priorSuccessfulPurchases < 1) return;

    // Atomic CAS, not findOne + save: this is the real gate against the
    // race above (and against this function itself somehow being invoked
    // twice for the same purchase) - only the caller that actually flips
    // pending->qualified may send the reward notification.
    const referral = await Referral.findOneAndUpdate(
      { referredUserId: userId, status: 'pending' },
      { $set: { status: 'qualified', qualifiedAt: new Date() } },
      { new: true },
    );
    if (!referral) return;

    await NotificationService.create({
      userId: String(referral.referrerId),
      audience: 'trader',
      category: 'system',
      title: 'Referral reward earned',
      message: `Someone you referred just bought their first challenge — you've earned ${usd(referral.rewardAmount)}.`,
      link: '/dashboard/referrals',
    });
    await notifyReferralEmail(referral.referrerId, 'qualified', referral.rewardAmount);

    logger.info({ referralId: referral._id, referrerId: referral.referrerId }, 'Referral qualified');
  },

  async listForUser(userId: string) {
    const referrals = await Referral.find({ referrerId: userId }).sort({ createdAt: -1 }).populate('referredUserId', 'fullName email');
    const totalEarned = referrals.filter((r) => r.status !== 'pending').reduce((sum, r) => sum + r.rewardAmount, 0);
    return { referrals, totalEarned };
  },

  async getMyCode(userId: string) {
    const user = await User.findById(userId).select('referralCode');
    return user?.referralCode;
  },

  async listAll(page = 1, limit = 20) {
    const [items, total] = await Promise.all([
      Referral.find()
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('referrerId', 'fullName email')
        .populate('referredUserId', 'fullName email'),
      Referral.countDocuments(),
    ]);
    return { items, total };
  },

  async markPaid(referralId: string, adminId: string) {
    const pending = await Referral.findById(referralId).select('referrerId referredUserId');
    if (pending) {
      if (String(pending.referrerId) === adminId) throw AppError.forbidden('Staff cannot pay their own referral reward');

      // The reward is earned by a real sale, so it can't be paid once that
      // sale has been refunded or disputed.
      const saleStands = await Payment.exists({
        userId: pending.referredUserId,
        purpose: 'challenge_purchase',
        status: 'succeeded',
        amount: { $gt: 0 },
        disputedAt: { $exists: false },
      });
      if (!saleStands) throw AppError.badRequest('The purchase behind this referral was refunded or disputed');
    }

    // Atomic CAS, not findById + save: two admins reviewing the payout
    // queue at the same time (or one admin double-clicking, since this
    // marks real money as disbursed) previously could both read
    // status:'qualified', both write 'paid', and both get back a 200 -
    // each reasonably concluding their own transfer is the one that's due.
    const referral = await Referral.findOneAndUpdate(
      { _id: referralId, status: 'qualified' },
      { $set: { status: 'paid', paidAt: new Date() } },
      { new: true },
    );
    if (!referral) return null;

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'referrals.marked_paid',
      targetType: 'Referral',
      targetId: referralId,
      metadata: { referrerId: String(referral.referrerId), rewardAmount: referral.rewardAmount },
    });

    await NotificationService.create({
      userId: String(referral.referrerId),
      audience: 'trader',
      category: 'system',
      title: 'Referral reward paid',
      message: `Your referral reward of ${usd(referral.rewardAmount)} has been sent.`,
      link: '/dashboard/referrals',
    });
    await notifyReferralEmail(referral.referrerId, 'paid', referral.rewardAmount);

    return referral;
  },
};
