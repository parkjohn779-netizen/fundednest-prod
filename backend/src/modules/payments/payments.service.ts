import Stripe from 'stripe';
import crypto from 'crypto';
import { nanoid } from 'nanoid';
import { Payment, PaymentPurpose } from '../../models/Payment';
import { ChallengePlan } from '../../models/ChallengePlan';
import { TradingAccount } from '../../models/TradingAccount';
import { Payout } from '../../models/Payout';
import { User } from '../../models/User';
import { AppError } from '../../common/errors/AppError';
import { env } from '../../config/env';
import { stripeClient } from './stripe.client';
import { razorpayClient } from './razorpay.client';
import { getAddonPriceUsd } from './addonPricing';
import { generateReferenceId } from '../../common/utils/generators';
import { withKeyedMutex } from '../../common/utils/keyedMutex';
import { AccountsService } from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { CouponService } from '../coupons/coupon.service';
import { ReferralService } from '../referrals/referral.service';
import { EmailService } from '../notifications/email.service';
import { renderPaymentFailedEmail } from '../notifications/templates/paymentFailed.template';
import { notifyAdmins } from '../notifications/adminAlert';
import { logger } from '../../config/logger';
import { AuthPayload } from '../../common/types/express';

const STAFF_ROLES = ['admin', 'super_admin', 'risk_manager'];

// Prices everywhere in the product (catalog, admin, invoices, emails) are
// USD - Razorpay only settles in INR, so this rate is applied once, right at
// the point of creating the Razorpay order, purely to compute what the
// customer's card/UPI is actually charged. Never used for display.
const USD_TO_INR_RATE = 96;

/** Rounds to a clean ₹100 so the amount shown on the Razorpay payment page reads as a normal price, not a jagged FX conversion. */
function usdToInrSubunits(amountUsd: number): number {
  const rupees = Math.round((amountUsd * USD_TO_INR_RATE) / 100) * 100;
  return rupees * 100; // paise
}

/**
 * HMAC accepts an empty key, and Stripe's verifier does too (confirmed against
 * stripe 16.12.0), so an unset secret would let anyone sign a valid-looking
 * event. Stripe stays legacy and optional, which is why this is a request-time
 * refusal as well as the boot-time guard in env.ts.
 */
function assertSigningSecret(secret: string): void {
  if (!secret) throw new AppError('Payment signing is not configured', 503, 'PAYMENT_SIGNING_UNAVAILABLE');
}

/**
 * Charges round to the nearest ₹100, so a refund converted back to USD can sit
 * a little under the catalogue price ($520 charges ₹49,900, which is $519.79).
 * Comparing in the currency actually charged gets "fully refunded" right.
 */
function isFullyRefunded(payment: { provider: string; amount: number; refundedAmount: number }): boolean {
  if (payment.provider === 'razorpay') return usdToInrSubunits(payment.refundedAmount) >= usdToInrSubunits(payment.amount);
  return payment.refundedAmount >= payment.amount - 0.01;
}

/** How long a paid order may sit unfulfilled before the sweep picks it up. Long enough that it never races the request still handling it. */
const PROVISIONING_RETRY_AFTER_MS = 5 * 60 * 1000;
const MAX_PROVISIONING_ATTEMPTS = 5;

interface CreateCheckoutInput {
  userId: string;
  purpose: PaymentPurpose;
  challengePlanId?: string;
  tradingAccountId?: string;
  couponCode?: string;
  phone?: string;
}

async function resolveAmount(input: CreateCheckoutInput): Promise<{ amount: number; description: string }> {
  if (input.purpose === 'challenge_purchase') {
    if (!input.challengePlanId) throw AppError.badRequest('challengePlanId is required');
    const plan = await ChallengePlan.findById(input.challengePlanId);
    if (!plan || !plan.isActive) throw AppError.notFound('Challenge plan not found or inactive');
    return { amount: plan.priceUsd, description: plan.name };
  }

  if (!input.tradingAccountId) throw AppError.badRequest('tradingAccountId is required for this purchase type');
  const account = await TradingAccount.findById(input.tradingAccountId);
  if (!account) throw AppError.notFound('Trading account not found');
  if (String(account.userId) !== input.userId) throw AppError.notFound('Trading account not found');

  // Refused before the customer pays: after capture the only remedy is a refund.
  if (input.purpose === 'loss_protection') {
    if (account.status !== 'active' || account.phase === 'funded') throw AppError.badRequest('Loss Protection is for active evaluation accounts');
    if (account.lossProtection) throw AppError.badRequest('This account already has Loss Protection');
  }
  if (input.purpose === 'reset_purchase') {
    const blocked = AccountsService.resetBlockedReason(account);
    if (blocked) throw AppError.badRequest(blocked);
  }

  const amount = await getAddonPriceUsd(input.purpose);
  return { amount, description: `${input.purpose.replace(/_/g, ' ')} — ${account.accountNumber}` };
}

export const PaymentsService = {
  async createCheckout(input: CreateCheckoutInput) {
    const user = await User.findById(input.userId);
    if (!user) throw AppError.notFound('User not found');

    const { amount: originalAmount, description } = await resolveAmount(input);

    let amount = originalAmount;
    let couponId: string | undefined;
    if (input.couponCode) {
      const discount = await CouponService.previewDiscount(input.couponCode, originalAmount);
      amount = discount.discountedAmount;
      couponId = discount.couponId;
      await CouponService.assertUserMayRedeem(couponId, input.userId);
    }

    // A deep discount can round to a ₹0 order, which Razorpay rejects.
    if (amount > 0 && usdToInrSubunits(amount) <= 0) {
      throw AppError.badRequest('This discount leaves an amount too small to charge');
    }

    const idempotencyKey = nanoid(24);

    const payment = await Payment.create({
      userId: input.userId,
      provider: 'razorpay',
      idempotencyKey,
      purpose: input.purpose,
      challengePlanId: input.challengePlanId,
      tradingAccountId: input.tradingAccountId,
      amount,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: generateReferenceId('INV'),
      metadata: {
        ...(couponId ? { couponId, couponCode: input.couponCode, originalAmount } : {}),
        ...(input.phone ? { phone: input.phone } : {}),
      },
    });

    // A coupon can discount to zero - fully-discounted purchases are
    // fulfilled directly without ever touching Razorpay. Redemption is
    // claimed (atomically, see CouponService.redeem) *before* granting
    // anything - a denied redemption here means no money changed hands, so
    // it's safe to just reject the checkout outright rather than
    // provisioning a free account off a coupon that was actually already
    // exhausted by a concurrent request.
    if (amount === 0) {
      if (couponId) {
        const redeemed = await CouponService.redeem(couponId);
        if (!redeemed) {
          payment.status = 'failed';
          payment.failureReason = 'coupon_redemption_limit_reached';
          await payment.save();
          throw AppError.badRequest('This coupon just reached its redemption limit - please try again without it or contact support');
        }
      }
      payment.status = 'succeeded';
      payment.provisioningState = 'pending';
      await payment.save();
      await this.provisionForPayment(payment);
      return { free: true as const, paymentId: payment._id, invoiceNumber: payment.invoiceNumber };
    }

    // Amount stays USD everywhere on our side (catalog, invoice, emails) -
    // Razorpay only settles in INR, so the conversion happens right here,
    // purely for what the order actually charges.
    const order = await razorpayClient.orders.create({
      amount: usdToInrSubunits(amount),
      currency: 'INR',
      receipt: idempotencyKey,
      notes: { paymentId: String(payment._id), purpose: input.purpose, description, amountUsd: amount },
    });

    payment.providerSessionId = order.id;
    await payment.save();

    return {
      free: false as const,
      orderId: order.id,
      keyId: env.RAZORPAY_KEY_ID,
      amountUsd: amount,
      amountInrPaise: usdToInrSubunits(amount),
      paymentId: payment._id,
      invoiceNumber: payment.invoiceNumber,
      name: user.fullName,
      email: user.email,
      description,
    };
  },

  /**
   * Called by the frontend's Razorpay checkout `handler` immediately after
   * the modal reports success - verifies the payment signature (HMAC of
   * `order_id|payment_id` with the key secret, per Razorpay's documented
   * scheme) and fulfills right away instead of waiting on the webhook. The
   * webhook (`handleRazorpayWebhook`) remains the durable source of truth -
   * this is purely a UX/latency shortcut, and reuses the same atomic
   * fulfillment path so a webhook that also arrives can't double-provision.
   */
  async verifyAndFulfill(orderId: string, razorpayPaymentId: string, signature: string) {
    assertSigningSecret(env.RAZORPAY_KEY_SECRET);
    const expected = crypto.createHmac('sha256', env.RAZORPAY_KEY_SECRET).update(`${orderId}|${razorpayPaymentId}`).digest('hex');

    const expectedBuf = Buffer.from(expected);
    const signatureBuf = Buffer.from(signature);
    if (expectedBuf.length !== signatureBuf.length || !crypto.timingSafeEqual(expectedBuf, signatureBuf)) {
      throw AppError.badRequest('Invalid payment signature');
    }

    const payment = await this.fulfillRazorpayPayment({ id: razorpayPaymentId, order_id: orderId });
    return { success: true, payment };
  },

  async handleStripeWebhook(rawBody: Buffer, signature: string) {
    assertSigningSecret(env.STRIPE_WEBHOOK_SECRET);
    let event: Stripe.Event;
    try {
      event = stripeClient.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
    } catch (err) {
      logger.warn({ err }, 'Stripe webhook signature verification failed');
      throw AppError.badRequest('Invalid webhook signature');
    }

    if (event.type === 'checkout.session.completed') {
      await this.fulfillCheckoutSession(event.data.object as Stripe.Checkout.Session, event.id);
    } else if (event.type === 'charge.refunded') {
      await this.recordRefundFromWebhook(event.data.object as Stripe.Charge, event.id);
    } else if (event.type === 'charge.dispute.created') {
      const dispute = event.data.object as Stripe.Dispute;
      await this.recordDispute(String(dispute.payment_intent), dispute.id);
    } else if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
      await this.markCheckoutFailed(event.data.object as Stripe.Checkout.Session, event.id);
    }

    return { received: true };
  },

  /**
   * Razorpay signs the raw webhook body with HMAC-SHA256 using the webhook
   * secret configured in the dashboard - unlike Stripe, there's no separate
   * top-level event id, so the payment entity's own id (unique per payment,
   * and Razorpay only ever captures a payment once) doubles as the CAS
   * dedupe key in fulfillRazorpayPayment/recordRefundFromRazorpayWebhook.
   */
  async handleRazorpayWebhook(rawBody: Buffer, signature: string) {
    assertSigningSecret(env.RAZORPAY_WEBHOOK_SECRET);
    const expected = crypto.createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex');
    const expectedBuf = Buffer.from(expected);
    const signatureBuf = Buffer.from(signature || '');
    if (expectedBuf.length !== signatureBuf.length || !crypto.timingSafeEqual(expectedBuf, signatureBuf)) {
      logger.warn('Razorpay webhook signature verification failed');
      throw AppError.badRequest('Invalid webhook signature');
    }

    const event = JSON.parse(rawBody.toString('utf8')) as {
      event: string;
      payload: {
        payment?: { entity: { id: string; order_id: string; notes?: Record<string, unknown> } };
        refund?: { entity: { id: string; payment_id: string; amount: number } };
        dispute?: { entity: { id: string } };
      };
    };

    if (event.event === 'payment.captured' && event.payload.payment) {
      await this.fulfillRazorpayPayment(event.payload.payment.entity);
    } else if (event.event === 'refund.processed' && event.payload.refund && event.payload.payment) {
      await this.recordRefundFromRazorpayWebhook(event.payload.refund.entity, event.payload.payment.entity);
    } else if (event.event === 'payment.failed' && event.payload.payment) {
      await this.markRazorpayPaymentFailed(event.payload.payment.entity);
    } else if ((event.event === 'payment.dispute.created' || event.event === 'payment.dispute.lost') && event.payload.payment && event.payload.dispute) {
      await this.recordDispute(event.payload.payment.entity.id, event.payload.dispute.entity.id);
    }

    return { received: true };
  },

  async markRazorpayPaymentFailed(entity: { order_id: string }) {
    const payment = await Payment.findOne({ providerSessionId: entity.order_id });
    if (!payment || payment.status !== 'pending') return;

    payment.status = 'failed';
    payment.failureReason = 'checkout_incomplete';
    await payment.save();

    const user = await User.findById(payment.userId).select('email');
    if (user) {
      await EmailService.send({
        to: user.email,
        subject: 'Your FundedNest payment didn’t go through',
        html: renderPaymentFailedEmail({ invoiceNumber: payment.invoiceNumber, amount: payment.amount }),
      });
    }
  },

  async fulfillRazorpayPayment(entity: { id: string; order_id: string }) {
    const payment = await Payment.findOne({ providerSessionId: entity.order_id });
    if (!payment) {
      logger.error({ orderId: entity.order_id }, 'Razorpay payment captured for an order with no matching Payment record');
      throw AppError.notFound('Payment record not found for this order');
    }

    // Same atomic CAS as the Stripe path: the live checkout page's
    // verifyAndFulfill call and the async webhook can both land for the same
    // payment (the customer confirms in-browser while the webhook is still
    // in flight, or the webhook retries) - only one of them can ever match
    // this filter and flip the status, so account provisioning below only
    // ever runs once.
    const updated = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $ne: 'succeeded' }, webhookEventIds: { $ne: entity.id } },
      { $set: { status: 'succeeded', providerPaymentIntentId: entity.id, provisioningState: 'pending' }, $push: { webhookEventIds: entity.id } },
      { new: true },
    );
    if (!updated) return payment;

    const couponId = updated.metadata?.couponId;
    if (typeof couponId === 'string') await CouponService.redeem(couponId);

    await AuditService.log({
      actorId: String(updated.userId),
      action: 'payments.succeeded',
      targetType: 'Payment',
      targetId: String(updated._id),
      metadata: { purpose: updated.purpose, amount: updated.amount },
    });

    await this.provisionForPayment(updated);
    return updated;
  },

  async recordRefundFromRazorpayWebhook(refund: { id: string; payment_id: string; amount: number }, paymentEntity: { id: string }) {
    // Refund amounts arrive in INR paise (whatever was actually charged) -
    // convert back to the USD figure this Payment's amount/refundedAmount
    // are tracked in, at the same fixed rate the original charge used, so
    // "fully refunded" compares apples to apples against payment.amount.
    const refundedUsd = Math.round((refund.amount / 100 / USD_TO_INR_RATE) * 100) / 100;

    // Atomic $inc gated on webhookEventIds not already containing this
    // refund's id, rather than the previous read-then-`.save()` - that
    // pattern let two different partial-refund webhooks for the same
    // payment race (one increment silently overwriting the other) and,
    // separately, let an admin-initiated refund (refundPayment) get
    // double-counted here too if its id was never recorded on the way in -
    // refundPayment now pushes its own refund id up front specifically so
    // this same $ne guard also dedupes against that path.
    const updated = await Payment.findOneAndUpdate(
      { providerPaymentIntentId: paymentEntity.id, webhookEventIds: { $ne: refund.id } },
      { $inc: { refundedAmount: refundedUsd }, $push: { webhookEventIds: refund.id } },
      { new: true },
    );
    if (!updated) return;

    const wasFullyRefunded = isFullyRefunded(updated);
    const status = wasFullyRefunded ? 'refunded' : 'partially_refunded';
    if (updated.status !== status) {
      await Payment.updateOne({ _id: updated._id }, { $set: { status } });
    }

    if (wasFullyRefunded) await this.reverseFulfilment(updated, 'refunded');
  },

  /**
   * The inverse of provisionForPayment, shared by every refund and dispute
   * path. Suspending (not closing or deleting) stops further trading and any
   * payout while leaving every record in place for an admin to review.
   *
   * Loss Protection is the exception: it grants nothing that can be used up,
   * so refunding it only removes the flag rather than suspending an account.
   */
  async reverseFulfilment(payment: InstanceType<typeof Payment>, cause: 'refunded' | 'disputed') {
    if (!payment.tradingAccountId) return;
    const accountId = String(payment.tradingAccountId);

    try {
      if (payment.purpose === 'loss_protection') {
        await TradingAccount.updateOne({ _id: accountId }, { $set: { lossProtection: false } });
        return;
      }

      const suspended = await AccountsService.suspendLineage(accountId, `Payment ${payment.invoiceNumber} was ${cause}`);
      if (suspended > 0) {
        await notifyAdmins({
          title: `Account suspended after payment ${cause === 'refunded' ? 'refund' : 'dispute'}`,
          message: `${suspended} account(s) for payment ${payment.invoiceNumber} (${payment.purpose}) were auto-suspended - review before reactivating.`,
          severity: 'high',
          link: '/admin/payments',
        });
      }
    } catch (err) {
      logger.error({ err, paymentId: String(payment._id) }, 'Failed to reverse fulfilment for a refunded or disputed payment');
      await notifyAdmins({
        title: 'Could not suspend account for a refunded or disputed payment',
        message: `Payment ${payment.invoiceNumber} was ${cause} but its account could not be suspended - act on this manually.`,
        severity: 'critical',
        link: '/admin/payments',
      });
    }
  },

  /** A dispute is treated as a refund for access purposes the moment it opens: the money is already held back. Winning one is an admin reactivation. */
  async recordDispute(providerPaymentId: string, disputeId: string) {
    const payment = await Payment.findOneAndUpdate(
      { providerPaymentIntentId: providerPaymentId, webhookEventIds: { $ne: disputeId } },
      { $set: { disputedAt: new Date() }, $push: { webhookEventIds: disputeId } },
      { new: true },
    );
    if (!payment) return;

    await AuditService.log({
      actorRole: 'system',
      action: 'payments.disputed',
      targetType: 'Payment',
      targetId: String(payment._id),
      metadata: { disputeId, amount: payment.amount },
    });
    await this.reverseFulfilment(payment, 'disputed');
  },

  /**
   * Finishes paid orders whose fulfilment died part-way. Payment status flips
   * before provisioning runs, so a webhook retry can't help: it sees
   * 'succeeded' and stops. Account creation is safe to repeat because
   * provisionForPayment checks sourcePaymentId. Add-ons are not retried: a
   * re-applied reset would wipe whatever the trader has done since, so those
   * go to a person.
   */
  async retryStuckProvisioning(): Promise<number> {
    const stuck = await Payment.find({
      provisioningState: 'pending',
      status: 'succeeded',
      updatedAt: { $lt: new Date(Date.now() - PROVISIONING_RETRY_AFTER_MS) },
    }).limit(50);

    let recovered = 0;
    for (const payment of stuck) {
      const attempts = (payment.provisioningAttempts ?? 0) + 1;
      const canRetry = payment.purpose === 'challenge_purchase' && attempts <= MAX_PROVISIONING_ATTEMPTS;
      try {
        if (!canRetry) throw new Error('Needs manual fulfilment');
        await Payment.updateOne({ _id: payment._id }, { $set: { provisioningAttempts: attempts } });
        await this.provisionForPayment(payment);
        recovered += 1;
      } catch (err) {
        logger.error({ err, paymentId: String(payment._id) }, 'Paid order is still not fulfilled');
        await Payment.updateOne({ _id: payment._id }, { $set: { provisioningAttempts: attempts } });
        await notifyAdmins({
          title: 'Paid order not fulfilled',
          message: `Payment ${payment.invoiceNumber} (${payment.purpose}) was charged but not fulfilled after ${attempts} attempt(s) - resolve it manually.`,
          severity: 'critical',
          link: '/admin/payments',
        });
      }
    }
    return recovered;
  },

  /**
   * Dunning: a checkout session that expires unpaid (24h default) or whose
   * async payment method (e.g. a bank debit) fails leaves the Payment stuck
   * on 'pending' forever with no signal to the trader. This closes the loop
   * so they know to retry instead of wondering why their account never
   * showed up.
   */
  async markCheckoutFailed(session: Stripe.Checkout.Session, eventId: string) {
    const paymentId = session.metadata?.paymentId;
    if (!paymentId) return;

    const payment = await Payment.findById(paymentId);
    if (!payment || payment.status !== 'pending' || payment.webhookEventIds.includes(eventId)) return;

    payment.status = 'failed';
    payment.failureReason = 'checkout_incomplete';
    payment.webhookEventIds.push(eventId);
    await payment.save();

    const user = await User.findById(payment.userId).select('email');
    if (user) {
      await EmailService.send({
        to: user.email,
        subject: 'Your FundedNest payment didn’t go through',
        html: renderPaymentFailedEmail({ invoiceNumber: payment.invoiceNumber, amount: payment.amount }),
      });
    }
  },

  async fulfillCheckoutSession(session: Stripe.Checkout.Session, eventId: string) {
    const paymentId = session.metadata?.paymentId;
    if (!paymentId) {
      logger.error({ sessionId: session.id }, 'Checkout session completed without paymentId metadata');
      return;
    }

    // Atomic CAS, not a read-then-save: Stripe retries a webhook it didn't
    // get a timely response to using the *same* event id, and
    // provisionForPayment below (account creation, email, referral
    // qualification) can easily take long enough for that retry to arrive
    // while this handler is still mid-flight. A plain findById + save (the
    // previous code) is a check-then-act race across two awaits - both
    // deliveries can read status:'pending' before either writes
    // 'succeeded', and both then provision a real trading account for one
    // payment. The filter below only matches (and only one concurrent
    // caller can win it) if this exact event hasn't already been recorded
    // and the payment hasn't already succeeded.
    const payment = await Payment.findOneAndUpdate(
      { _id: paymentId, provider: 'stripe', status: { $ne: 'succeeded' }, webhookEventIds: { $ne: eventId } },
      { $set: { status: 'succeeded', providerPaymentIntentId: String(session.payment_intent ?? ''), provisioningState: 'pending' }, $push: { webhookEventIds: eventId } },
      { new: true },
    );
    if (!payment) {
      const exists = await Payment.exists({ _id: paymentId });
      if (!exists) logger.error({ paymentId }, 'Payment record not found for completed checkout session');
      return;
    }

    // Unlike the zero-amount path above, real money already changed hands
    // via Stripe by the time this webhook fires - a coupon that turns out
    // to have been exhausted by a concurrent redemption is a minor
    // marketing-budget overrun, not something worth denying a paying
    // customer's account over, so the (still atomic) result isn't gated on.
    const couponId = payment.metadata?.couponId;
    if (typeof couponId === 'string') await CouponService.redeem(couponId);

    await AuditService.log({
      actorId: String(payment.userId),
      action: 'payments.succeeded',
      targetType: 'Payment',
      targetId: String(payment._id),
      metadata: { purpose: payment.purpose, amount: payment.amount },
    });

    await this.provisionForPayment(payment);
  },

  async provisionForPayment(payment: InstanceType<typeof Payment>) {
    if (payment.purpose === 'challenge_purchase') {
      if (!payment.challengePlanId) return;
      const plan = await ChallengePlan.findById(payment.challengePlanId);
      if (!plan) return;

      const existing = await TradingAccount.findOne({ sourcePaymentId: payment._id });
      if (existing) {
        payment.tradingAccountId = existing._id;
        payment.provisioningState = 'done';
        await payment.save();
        return;
      }

      const { account } = await AccountsService.createAccountFromPayment({
        userId: String(payment.userId),
        challengeType: plan.challengeType,
        accountSize: plan.accountSize,
        ruleSetKey: plan.ruleSetKey,
        challengePlanId: String(plan._id),
        ruleSetOverrides: {
          profitTargetPhase1: plan.profitTargetPhase1,
          profitTargetPhase2: plan.profitTargetPhase2,
          dailyLossPercent: plan.dailyLossPercent,
          totalLossPercent: plan.totalLossPercent,
          minTradingDays: plan.minTradingDays,
          consistencyRulePercent: plan.consistencyRulePercent,
          maxPositions: plan.maxPositions,
          maxLotSize: plan.maxLotSize,
        },
        payment: { id: String(payment._id), invoiceNumber: payment.invoiceNumber, amountUsd: payment.amount },
      });

      // Not set at checkout-session creation time for this purpose (there's
      // no account yet to reference) - recorded now so a later refund/
      // chargeback (recordRefundFromWebhook) has a way to find and suspend
      // the account this specific payment paid for.
      payment.tradingAccountId = account._id;
      payment.provisioningState = 'done';
      await payment.save();

      await ReferralService.qualifyIfFirstPurchase(String(payment.userId));
      return;
    }

    if (!payment.tradingAccountId) return;
    const accountId = String(payment.tradingAccountId);

    if (payment.purpose === 'reset_purchase') await AccountsService.applyResetPurchase(accountId);
    if (payment.purpose === 'loss_protection') await AccountsService.applyLossProtection(accountId);
    if (payment.purpose === 'fast_track') await AccountsService.applyFastTrack(accountId);
    payment.provisioningState = 'done';
    await payment.save();
  },

  async recordRefundFromWebhook(charge: Stripe.Charge, eventId: string) {
    const payment = await Payment.findOne({ providerPaymentIntentId: String(charge.payment_intent) });
    if (!payment || payment.webhookEventIds.includes(eventId)) return;

    payment.refundedAmount = charge.amount_refunded / 100;
    const wasFullyRefunded = payment.refundedAmount >= payment.amount;
    payment.status = wasFullyRefunded ? 'refunded' : 'partially_refunded';
    payment.webhookEventIds.push(eventId);
    await payment.save();

    if (wasFullyRefunded) await this.reverseFulfilment(payment, 'refunded');
  },

  async refundPayment(paymentId: string, adminId: string, amount?: number, reason?: string) {
    // Two admins (or one admin double-clicking before the button's disabled
    // state lands) refunding the same payment concurrently would otherwise
    // both read the same `remaining`, both pass the check below, and both
    // call the gateway - serializing per-payment closes that window. The
    // remaining-amount check inside is still the DB-level backstop this
    // relies on, per the pattern this mutex is documented for.
    return withKeyedMutex(`refund:${paymentId}`, async () => {
      const payment = await Payment.findById(paymentId);
      if (!payment) throw AppError.notFound('Payment not found');
      if (payment.status !== 'succeeded' && payment.status !== 'partially_refunded') {
        throw AppError.badRequest('Only succeeded payments can be refunded');
      }
      if (!payment.providerPaymentIntentId) throw AppError.badRequest('No payment intent to refund');

      // The gateway SDK would eventually reject an over-refund itself, but
      // only after a real API round-trip and with whatever generic error
      // shape it returns - checking against what's actually left to refund
      // here gives a clean, immediate validation error instead of a raw
      // provider exception.
      const remaining = payment.amount - payment.refundedAmount;
      if (amount !== undefined && amount > remaining + 0.01) {
        throw AppError.badRequest(`Refund amount cannot exceed the remaining refundable amount ($${remaining.toFixed(2)})`);
      }

      if (payment.provider === 'razorpay') {
        // Razorpay settles in INR - a partial refund amount (given in USD by
        // the caller) needs the same fixed conversion the original charge
        // used, so the rupees actually refunded match what the customer paid.
        const refund = await razorpayClient.payments.refund(payment.providerPaymentIntentId, {
          amount: amount ? usdToInrSubunits(amount) : undefined,
        });
        const refundedUsd = amount ?? (refund.amount ?? 0) / 100 / USD_TO_INR_RATE;
        payment.refundedAmount = Math.round((payment.refundedAmount + refundedUsd) * 100) / 100;
        // Without recording this refund's id here, the async refund.processed
        // webhook Razorpay sends for this exact refund has no way to know it
        // was already applied - recordRefundFromRazorpayWebhook's only dedupe
        // guard is checking webhookEventIds, so it would add the same amount
        // a second time when the webhook lands (confirmed as a real bug: an
        // admin refund followed by its own webhook double-counted the
        // refunded total and could falsely trigger the full-refund
        // auto-suspend on a payment that was only partially refunded).
        payment.webhookEventIds.push(refund.id);
      } else {
        // Legacy - only ever reached for historical payments made before the
        // Razorpay cutover, so they can still be refunded/tracked correctly.
        const refund = await stripeClient.refunds.create({
          payment_intent: payment.providerPaymentIntentId,
          amount: amount ? Math.round(amount * 100) : undefined,
        });
        payment.refundedAmount += (refund.amount ?? 0) / 100;
      }
      const wasFullyRefunded = isFullyRefunded(payment);
      payment.status = wasFullyRefunded ? 'refunded' : 'partially_refunded';
      await payment.save();

      await AuditService.log({
        actorId: adminId,
        actorRole: 'admin',
        action: 'payments.refunded',
        targetType: 'Payment',
        targetId: paymentId,
        metadata: { amount: amount ?? payment.amount, reason },
      });

      // Recording the refund id above makes the provider's webhook a no-op,
      // so this path has to reverse fulfilment itself.
      if (wasFullyRefunded) await this.reverseFulfilment(payment, 'refunded');

      return payment;
    });
  },

  async getInvoice(paymentId: string, auth: AuthPayload) {
    const payment = await Payment.findById(paymentId).populate<{ userId: { _id: unknown; fullName: string; email: string } }>(
      'userId',
      'fullName email',
    );
    if (!payment) throw AppError.notFound('Payment not found');
    if (!STAFF_ROLES.includes(auth.role) && String(payment.userId._id) !== auth.sub) {
      throw AppError.notFound('Payment not found');
    }

    return {
      invoiceNumber: payment.invoiceNumber,
      issuedAt: payment.createdAt,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      purpose: payment.purpose,
      refundedAmount: payment.refundedAmount,
      billedTo: payment.userId,
    };
  },

  async listForUser(userId: string) {
    return Payment.find({ userId }).sort({ createdAt: -1 });
  },

  async listAll(page = 1, limit = 20) {
    const [items, total] = await Promise.all([
      Payment.find()
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('userId', 'fullName email'),
      Payment.countDocuments(),
    ]);
    return { items, total };
  },

  /** Admin revenue dashboard: total revenue, daily series for the last 30 days, and firm profit (revenue minus trader payouts). */
  async getRevenueStats() {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [totalRevenueAgg, dailySeries, paidPayoutsAgg] = await Promise.all([
      Payment.aggregate<{ _id: null; total: number }>([
        { $match: { status: { $in: ['succeeded', 'partially_refunded'] } } },
        { $group: { _id: null, total: { $sum: { $subtract: ['$amount', '$refundedAmount'] } } } },
      ]),
      Payment.aggregate<{ _id: string; total: number; count: number }>([
        { $match: { status: { $in: ['succeeded', 'partially_refunded'] }, createdAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, total: { $sum: { $subtract: ['$amount', '$refundedAmount'] } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Payout.aggregate<{ _id: null; total: number }>([
        { $match: { status: 'paid' } },
        { $group: { _id: null, total: { $sum: '$traderShare' } } },
      ]),
    ]);

    const totalRevenue = totalRevenueAgg[0]?.total ?? 0;
    const totalPaidToTraders = paidPayoutsAgg[0]?.total ?? 0;

    return {
      totalRevenue,
      totalPaidToTraders,
      firmProfit: totalRevenue - totalPaidToTraders,
      dailySeries: dailySeries.map((d) => ({ date: d._id, revenue: d.total, count: d.count })),
    };
  },
};
