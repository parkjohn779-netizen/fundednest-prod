import { Types } from 'mongoose';
import { TradingAccount, ITradingAccount } from '../../models/TradingAccount';
import { User } from '../../models/User';
import { Trade } from '../../models/Trade';
import { Position } from '../../models/Position';
import { RuleViolation, ViolationType } from '../../models/RuleViolation';
import { checkDailyLoss, checkTotalLoss } from './drawdown.rules';
import { checkProfitTarget, ProfitTargetResult } from './profitTarget.rules';
import { checkConsistencyRule } from './consistency.rules';
import { hasMetMinimumTradingDays, dayKeyFromDate } from './tradingDays.rules';
import { hasCompletedFullCalendarMonth, checkScalingEligibility } from './scaling.rules';
import { NotificationService } from '../notifications/notification.service';
import { EmailService, EmailAttachment } from '../notifications/email.service';
import { renderAccountStatusChangeEmail } from '../notifications/templates/accountStatusChange.template';
import { EmailSection } from '../notifications/templates/emailLayout';
import { AuditService } from '../audit/audit.service';
import { emitToSocketBus } from '../../sockets/socketBus';
import { forceCloseAllOpenPositions } from '../trading/closePositionCore';
import { CertificateService } from '../certificates/certificate.service';
import { AccountsService } from '../accounts/accounts.service';
import { LedgerService } from '../ledger/ledger.service';
import { buildPhaseClearanceCertificatePdf, buildFundedCertificatePdf } from '../certificates/certificatePdf';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { DailyProfit } from './types';
import { usdCompact } from '../../common/utils/format';

const CHALLENGE_TYPE_LABEL: Record<string, string> = {
  one_step: 'One Step',
  two_step: 'Two Step',
  instant_funding: 'Instant Funding',
};

function verifyUrlFor(certId: string): string {
  return `${env.CLIENT_URL}/verify/${encodeURIComponent(certId)}`;
}

/** Scaling-plan constants: every full calendar month a funded account grows its realized balance by SCALE_UP_TRIGGER_GROWTH_PERCENT with zero rule violations, its size and profit split increase, up to MAX_SCALING_LEVEL times. */
const MAX_SCALING_LEVEL = 4;
const SCALE_UP_TRIGGER_GROWTH_PERCENT = 10;
const SCALE_UP_SIZE_GROWTH_PERCENT = 25;
const SCALE_UP_PROFIT_SPLIT_BONUS = 5;
const MAX_PROFIT_SPLIT = 90;

async function notifyAccountEmail(
  userId: Types.ObjectId,
  kind: 'breached' | 'phase_passed' | 'funded' | 'scaled',
  accountNumber: string,
  detail?: string,
  sections?: EmailSection[],
  attachments?: EmailAttachment[],
) {
  const user = await User.findById(userId).select('email fullName');
  if (!user) return;
  const subject =
    kind === 'breached'
      ? `Account ${accountNumber} breached`
      : kind === 'funded'
        ? `You're funded — ${accountNumber}`
        : kind === 'scaled'
          ? `Account scaled up — ${accountNumber}`
          : `Phase passed — ${accountNumber}`;
  await EmailService.send({
    to: user.email,
    subject,
    html: renderAccountStatusChangeEmail(kind, { accountNumber, detail, sections, traderName: user.fullName?.split(' ')[0] }),
    attachments,
  });
}

export async function getDailyProfits(accountId: string, sinceDate: Date): Promise<DailyProfit[]> {
  // Both 'close' and 'partial_close' realize PnL onto the account balance
  // (see closePositionCore.ts) - matching only 'close' let a trader route
  // an entire day's profit through partial closes and have it silently
  // excluded from the consistency-rule aggregate, while that same profit
  // still counted toward the balance-based profit-target check below.
  const rows = await Trade.aggregate<{ _id: string; profit: number }>([
    { $match: { tradingAccountId: new Types.ObjectId(accountId), action: { $in: ['close', 'partial_close'] }, createdAt: { $gte: sinceDate } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, profit: { $sum: '$pnl' } } },
  ]);

  return rows.map((r) => ({ dayKey: r._id, profit: r.profit }));
}

async function getTradingDayKeys(accountId: string, sinceDate: Date): Promise<string[]> {
  const trades = await Trade.find({ tradingAccountId: accountId, action: 'open', createdAt: { $gte: sinceDate } })
    .select('createdAt')
    .lean();
  return trades.map((t) => dayKeyFromDate(t.createdAt));
}

async function recordViolation(
  account: ITradingAccount,
  type: ViolationType,
  severity: 'warning' | 'breach',
  details: Record<string, unknown>,
) {
  await RuleViolation.create({
    tradingAccountId: account._id,
    userId: account.userId,
    type,
    severity,
    details,
    triggeredAt: new Date(),
  });

  await AuditService.log({
    actorId: String(account.userId),
    action: `rule_engine.${type}`,
    targetType: 'TradingAccount',
    targetId: String(account._id),
    metadata: { severity, ...details },
  });

  emitToSocketBus('account:rule_update', {
    accountId: String(account._id),
    type,
    severity,
    details,
  });
}

/**
 * Formats the raw checkDailyLoss/checkTotalLoss result (usedPercent,
 * limitPercent, thresholdEquity) that's already recorded to RuleViolation
 * into readable rows for the breach email - previously only the humanized
 * violation type ("daily loss breach") reached the trader, not the actual
 * numbers that explain why.
 */
function buildBreachEvidenceSections(type: ViolationType, details: Record<string, unknown>): EmailSection[] {
  const usedPercent = details.usedPercent;
  const limitPercent = details.limitPercent;
  const thresholdEquity = details.thresholdEquity;
  if (typeof usedPercent !== 'number' || typeof limitPercent !== 'number') return [];

  return [
    {
      label: 'BREACH DETAILS',
      tone: 'danger',
      rows: [
        { label: 'Rule violated', value: type.replace(/_/g, ' ') },
        { label: 'Loss used', value: `${usedPercent.toFixed(2)}%` },
        { label: 'Limit', value: `${limitPercent}%` },
        ...(typeof thresholdEquity === 'number' ? [{ label: 'Breach threshold', value: `${usdCompact(thresholdEquity)}` }] : []),
      ],
    },
  ];
}

/**
 * Loss Protection: the first breach during an evaluation restarts the phase at
 * its starting balance instead of failing it. Funded accounts are excluded,
 * because restoring their balance would hand back real payable profit.
 *
 * Positions are closed before the protection is spent: if a close can't run
 * (no live quote), the account is left for the next evaluation rather than
 * restored on top of exposure that is still moving. Returns true if the
 * account was saved.
 */
async function applyLossProtection(account: ITradingAccount, type: ViolationType, details: Record<string, unknown>): Promise<boolean> {
  if (!account.lossProtection || account.lossProtectionUsedAt || account.phase === 'funded') return false;

  await Position.updateMany({ tradingAccountId: account._id, status: 'pending' }, { $set: { status: 'cancelled' } });
  await forceCloseAllOpenPositions(String(account._id), 'account_breach');
  if (await Position.exists({ tradingAccountId: account._id, status: 'open' })) return true;

  const before = await TradingAccount.findById(account._id).select('balance phaseStartBalance');
  if (!before) return false;
  const restartAt = before.phaseStartBalance;
  const now = new Date();

  // Claimed atomically: overlapping evaluations of one breach must use it once.
  const saved = await TradingAccount.findOneAndUpdate(
    { _id: account._id, status: 'active', lossProtection: true, lossProtectionUsedAt: { $exists: false } },
    {
      $set: {
        lossProtectionUsedAt: now,
        balance: restartAt,
        equity: restartAt,
        highestEquity: restartAt,
        dayStartEquity: restartAt,
        dayStartDate: dayKeyFromDate(now),
        phaseStartedAt: now,
        tradingDaysCount: 0,
      },
    },
    { new: true },
  );
  if (!saved) return false;

  await LedgerService.record({
    tradingAccountId: saved._id,
    type: 'RESET',
    amount: restartAt - before.balance,
    balanceAfter: restartAt,
    description: 'Loss Protection restarted the phase after a breach',
  });
  await recordViolation(saved, type, 'warning', { ...details, lossProtectionUsed: true });
  await NotificationService.create({
    userId: String(saved.userId),
    audience: 'trader',
    category: 'system',
    title: 'Loss Protection used',
    message: `Account ${saved.accountNumber} hit its ${type.replace(/_/g, ' ')} limit. Loss Protection restarted this phase at its starting balance. It can only be used once.`,
    link: `/dashboard/rule-tracker?account=${saved._id}`,
  });
  emitToSocketBus('account:status_change', { accountId: String(saved._id), status: 'active', reason: 'loss_protection_used' });
  return true;
}

async function breachAccount(account: ITradingAccount, type: ViolationType, details: Record<string, unknown>) {
  if (await applyLossProtection(account, type, details)) return;

  // Atomic active->breached CAS, not a plain save(): evaluateAccount runs
  // once per open position per tick (positionMonitor deliberately
  // parallelizes symbols), so two overlapping evaluations can both read
  // status==='active' and both land here. Whichever request actually flips
  // the status wins; the loser must produce NO side effects - previously
  // both ran forceCloseAllOpenPositions, recorded duplicate RuleViolations,
  // and sent the trader two breach emails.
  const updated = await TradingAccount.findOneAndUpdate(
    { _id: account._id, status: 'active' },
    { $set: { status: 'breached', breachedAt: new Date(), breachReason: type } },
    { new: true },
  );
  if (!updated) return;
  account.status = updated.status;
  account.breachedAt = updated.breachedAt;
  account.breachReason = updated.breachReason;

  // A breached account must stop carrying market risk immediately - without
  // this, open positions stayed open indefinitely (positionMonitor doesn't
  // check account status) and losses could run well past the configured
  // daily/total loss ceiling that just triggered this breach.
  await Position.updateMany({ tradingAccountId: account._id, status: 'pending' }, { $set: { status: 'cancelled' } });
  await forceCloseAllOpenPositions(String(account._id), 'account_breach');

  await recordViolation(account, type, 'breach', details);

  await NotificationService.create({
    userId: String(account.userId),
    audience: 'trader',
    category: 'account_breached',
    title: 'Account breached',
    message: `Your account ${account.accountNumber} has been breached: ${type.replace(/_/g, ' ')}.`,
    link: `/dashboard/rule-tracker?account=${account._id}`,
  });

  await notifyAccountEmail(account.userId, 'breached', account.accountNumber, undefined, buildBreachEvidenceSections(type, details));

  emitToSocketBus('account:status_change', { accountId: String(account._id), status: 'breached', reason: type });
}

async function advanceAccountPhase(account: ITradingAccount, profitTarget?: ProfitTargetResult): Promise<ITradingAccount | null> {
  const detail = profitTarget
    ? `hit ${profitTarget.currentProfitPercent.toFixed(1)}% profit against a ${profitTarget.targetPercent}% target`
    : undefined;
  const isFinalPhase =
    account.challengeType === 'one_step' ||
    (account.challengeType === 'two_step' && account.phase === 'phase_2');

  if (isFinalPhase) {
    // Fresh-account-per-phase lifecycle: the challenge account that hit the
    // target is locked read-only as PASSED, and a brand-new funded-stage
    // account (fresh number/credentials/ledger, nominal starting balance)
    // is provisioned in its place. provisionSuccessorAccount's atomic
    // active->passed claim is the idempotency gate - a concurrent duplicate
    // evaluation gets null back and runs no side effects, so the trader
    // can never receive two funded accounts (or two of anything below).
    const result = await AccountsService.provisionSuccessorAccount(String(account._id), 'funded');
    if (!result) return null;
    const { oldAccount, successor } = result;
    account.status = oldAccount.status;

    await TradingAccount.updateOne({ _id: successor._id }, { $set: { fundedAt: new Date() } });

    const fundedAttachments: EmailAttachment[] = [];

    // The phase clearance is the OLD account's achievement (its number is
    // on the certificate); the funded certificate belongs to the NEW
    // funded-stage account. Both PDFs ride the same congratulations email.
    if (oldAccount.challengeType === 'two_step') {
      const phase2Cert = await CertificateService.issuePhaseClearanceCertificate(
        oldAccount,
        'Phase 2 Clearance',
        oldAccount.ruleSet.profitTargetPhase2 ?? 0,
      );
      if (phase2Cert) {
        try {
          const pdf = await buildPhaseClearanceCertificatePdf({
            certId: phase2Cert.certId,
            traderName: phase2Cert.traderDisplayName,
            phaseLabel: phase2Cert.phaseLabel,
            accountSize: phase2Cert.accountSize,
            profitTargetPercent: phase2Cert.profitTargetPercent,
            dailyLossPercent: phase2Cert.dailyLossPercent,
            clearedAt: phase2Cert.clearedAt,
            verifyUrl: verifyUrlFor(phase2Cert.certId),
          });
          fundedAttachments.push({
            filename: `FundedNest-Phase-Clearance-Certificate-${oldAccount.accountNumber}.pdf`,
            contentBase64: pdf.toString('base64'),
            contentType: 'application/pdf',
          });
        } catch (err) {
          logger.error({ err, accountId: String(oldAccount._id) }, 'Failed to build phase 2 clearance certificate PDF for email attachment');
        }
      }
    }

    const certificate = await CertificateService.issueCertificateOnce(successor);

    await AuditService.log({
      actorId: String(oldAccount.userId),
      action: 'rule_engine.account_funded',
      targetType: 'TradingAccount',
      targetId: String(successor._id),
      metadata: { passedChallengeAccount: oldAccount.accountNumber, passedChallengeAccountId: String(oldAccount._id) },
    });

    await NotificationService.create({
      userId: String(oldAccount.userId),
      audience: 'trader',
      category: 'account_funded',
      title: 'Congratulations — you are funded!',
      message: `Account ${oldAccount.accountNumber} passed its evaluation. Your new funded account ${successor.accountNumber} is ready — credentials have been emailed to you.`,
      link: `/dashboard/overview?account=${successor._id}`,
    });

    if (certificate) {
      try {
        const pdf = await buildFundedCertificatePdf({
          certId: certificate.certId,
          traderName: certificate.traderDisplayName,
          accountSize: certificate.accountSize,
          challengeTypeLabel: CHALLENGE_TYPE_LABEL[certificate.challengeType] ?? certificate.challengeType,
          profitSplitPercent: certificate.profitSplit,
          issuedAt: certificate.issuedAt,
          verifyUrl: verifyUrlFor(certificate.certId),
        });
        fundedAttachments.push({
          filename: `FundedNest-Funded-Certificate-${successor.accountNumber}.pdf`,
          contentBase64: pdf.toString('base64'),
          contentType: 'application/pdf',
        });
      } catch (err) {
        logger.error({ err, accountId: String(successor._id) }, 'Failed to build funded certificate PDF for email attachment');
      }
    }

    await notifyAccountEmail(oldAccount.userId, 'funded', successor.accountNumber, detail, undefined, fundedAttachments.length ? fundedAttachments : undefined);

    // The old account's own room broadcast is what triggers connected
    // dashboards to reload their account list - which is how the successor
    // first appears client-side (no client is subscribed to an account
    // that didn't exist a second ago).
    emitToSocketBus('account:status_change', { accountId: String(oldAccount._id), status: 'passed', phase: oldAccount.phase });
    return successor;
  }

  // two_step phase_1 -> phase_2: same fresh-account mechanics, next stage
  // starts at the nominal size on a brand-new account.
  const result = await AccountsService.provisionSuccessorAccount(String(account._id), 'phase_2');
  if (!result) return null;
  const { oldAccount, successor } = result;
  account.status = oldAccount.status;

  await AuditService.log({
    actorId: String(oldAccount.userId),
    action: 'rule_engine.phase_advanced',
    targetType: 'TradingAccount',
    targetId: String(successor._id),
    metadata: { newPhase: 'phase_2', passedAccount: oldAccount.accountNumber, passedAccountId: String(oldAccount._id) },
  });

  await NotificationService.create({
    userId: String(oldAccount.userId),
    audience: 'trader',
    category: 'account_passed',
    title: 'Phase 1 passed',
    message: `Account ${oldAccount.accountNumber} passed Phase 1. Your new Phase 2 account ${successor.accountNumber} is ready — credentials have been emailed to you.`,
    link: `/dashboard/challenges?account=${successor._id}`,
  });

  let phaseAttachments: EmailAttachment[] | undefined;
  const phaseCert = await CertificateService.issuePhaseClearanceCertificate(
    oldAccount,
    'Phase 1 Clearance',
    oldAccount.ruleSet.profitTargetPhase1,
  );
  if (phaseCert) {
    try {
      const pdf = await buildPhaseClearanceCertificatePdf({
        certId: phaseCert.certId,
        traderName: phaseCert.traderDisplayName,
        phaseLabel: phaseCert.phaseLabel,
        accountSize: phaseCert.accountSize,
        profitTargetPercent: phaseCert.profitTargetPercent,
        dailyLossPercent: phaseCert.dailyLossPercent,
        clearedAt: phaseCert.clearedAt,
        verifyUrl: verifyUrlFor(phaseCert.certId),
      });
      phaseAttachments = [
        { filename: `FundedNest-Phase-Clearance-Certificate-${oldAccount.accountNumber}.pdf`, contentBase64: pdf.toString('base64'), contentType: 'application/pdf' },
      ];
    } catch (err) {
      logger.error({ err, accountId: String(oldAccount._id) }, 'Failed to build phase clearance certificate PDF for email attachment');
    }
  }

  await notifyAccountEmail(oldAccount.userId, 'phase_passed', oldAccount.accountNumber, detail, undefined, phaseAttachments);

  emitToSocketBus('account:status_change', { accountId: String(oldAccount._id), status: 'passed', phase: oldAccount.phase });
  return successor;
}

export const RuleEngineService = {
  /**
   * Full evaluation pass for an account: drawdown breach checks first
   * (highest priority - a breach ends the challenge immediately), then
   * profit-target / consistency / trading-days checks for phase advancement.
   * Safe to call after every equity-changing event (trade close, EOD snapshot).
   */
  async evaluateAccount(accountId: string): Promise<ITradingAccount> {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw new Error(`TradingAccount ${accountId} not found`);

    if (account.status !== 'active') return account;

    // A breach can't be undone, so it is never decided on incomplete equity.
    // The next fully priced tick evaluates the account.
    if (account.equityFullyPriced === false) return account;

    const dailyLoss = checkDailyLoss(account.equity, account.dayStartEquity, account.ruleSet.dailyLossPercent);
    if (dailyLoss.breached) {
      await breachAccount(account, 'daily_loss_breach', { ...dailyLoss });
      return account;
    }

    const totalLoss = checkTotalLoss(
      account.equity,
      account.initialBalance,
      account.ruleSet.totalLossPercent,
      account.ruleSet.drawdownMode ?? 'static',
      account.highestEquity,
    );
    if (totalLoss.breached) {
      await breachAccount(account, 'total_loss_breach', { ...totalLoss });
      return account;
    }

    if (account.phase === 'funded') {
      // Instant Funding/Live accounts are funded from day one, so this is
      // the only place their consistency rule can ever be checked -
      // evaluation-tier accounts stop here entirely, but these two kinds
      // carry a real, enforced limit (see ruleSets.ts's INSTANT_LIVE_BASE).
      // Checked against the current scaling cycle window, not lifetime,
      // since that's the one place a violation actually has a consequence:
      // it disqualifies that month's scale-up (evaluateScaling counts
      // RuleViolation documents since scalingCycleStartAt).
      if ((account.accountKind === 'instant_funding' || account.accountKind === 'live') && account.scalingCycleStartAt) {
        const dailyProfits = await getDailyProfits(accountId, account.scalingCycleStartAt);
        const consistency = checkConsistencyRule(dailyProfits, account.ruleSet.consistencyRulePercent);
        // Once per cycle: this runs on every tick, and one violation is all
        // the scaling check needs.
        if (consistency.violated) {
          const alreadyRecorded = await RuleViolation.exists({
            tradingAccountId: account._id,
            type: 'consistency_rule',
            triggeredAt: { $gte: account.scalingCycleStartAt },
          });
          if (!alreadyRecorded) await recordViolation(account, 'consistency_rule', 'warning', { ...consistency });
        }
      }
      return account;
    }

    const targetPercent =
      account.phase === 'phase_1' ? account.ruleSet.profitTargetPhase1 : account.ruleSet.profitTargetPhase2 ?? 0;

    // Realized balance only, not floating equity - and the book must be
    // flat. Otherwise a single still-open position with a favorable tick
    // can push floating equity past target while the same unrealized gain
    // is invisible to the consistency-rule check below (which only sees
    // closed trades), letting a trader advance on paper gains that were
    // never actually subjected to that check.
    const openPositionCount = await Position.countDocuments({ tradingAccountId: accountId, status: 'open' });
    if (openPositionCount > 0) return account;

    const profitTarget = checkProfitTarget(account.balance, account.phaseStartBalance, targetPercent);
    if (!profitTarget.reached) return account;

    const dailyProfits = await getDailyProfits(accountId, account.phaseStartedAt);
    const consistency = checkConsistencyRule(dailyProfits, account.ruleSet.consistencyRulePercent);
    if (consistency.violated) {
      await recordViolation(account, 'consistency_rule', 'warning', { ...consistency });
      return account;
    }

    const tradeDayKeys = await getTradingDayKeys(accountId, account.phaseStartedAt);
    const metMinDays = hasMetMinimumTradingDays(tradeDayKeys, account.ruleSet.minTradingDays);
    account.tradingDaysCount = new Set(tradeDayKeys).size;
    if (!metMinDays) {
      await account.save();
      return account;
    }

    await advanceAccountPhase(account, profitTarget);
    return account;
  },

  /**
   * Runs once a month per funded account (see jobs/accountScaling.job.ts).
   * A clean cycle (>=10% realized growth, zero violations since the cycle
   * started) grows the account +25% and its profit split +5pp, up to
   * MAX_SCALING_LEVEL times. The cycle resets every month regardless of
   * outcome - a missed month doesn't freeze the clock waiting for a good one.
   */
  async evaluateScaling(accountId: string): Promise<ITradingAccount> {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw new Error(`TradingAccount ${accountId} not found`);
    if (account.phase !== 'funded' || account.status !== 'active' || !account.scalingEnabled) return account;
    if (!account.scalingCycleStartAt || account.scalingCycleStartBalance === undefined) return account;
    if (!hasCompletedFullCalendarMonth(account.scalingCycleStartAt, new Date())) return account;

    const growthPercent = ((account.balance - account.scalingCycleStartBalance) / account.scalingCycleStartBalance) * 100;
    const violationCount = await RuleViolation.countDocuments({
      tradingAccountId: account._id,
      triggeredAt: { $gte: account.scalingCycleStartAt },
    });
    const eligibility = checkScalingEligibility(growthPercent, violationCount, account.scalingLevel, MAX_SCALING_LEVEL, SCALE_UP_TRIGGER_GROWTH_PERCENT);

    // Only capital is added, as a flat delta on every balance figure.
    // Multiplying the balance would multiply the profit inside it too, and
    // that invented profit would be withdrawable. Both cases are 0 / ratio 1
    // when ineligible so they share one atomic write below.
    const ratio = eligibility.eligible ? 1 + SCALE_UP_SIZE_GROWTH_PERCENT / 100 : 1;
    const capitalAdded = account.initialBalance * (ratio - 1);
    const set: Record<string, unknown> = {
      // Reset the cycle whether or not this round scaled up.
      scalingCycleStartAt: new Date(),
      scalingCycleStartBalance: account.balance + capitalAdded,
    };
    if (eligibility.eligible) {
      set.profitSplit = Math.min(MAX_PROFIT_SPLIT, account.profitSplit + SCALE_UP_PROFIT_SPLIT_BONUS);
      set.scalingLevel = account.scalingLevel + 1;
    }
    const inc: Record<string, number> = {
      initialBalance: capitalAdded,
      balance: capitalAdded,
      equity: capitalAdded,
      highestEquity: capitalAdded,
      dayStartEquity: capitalAdded,
      phaseStartBalance: capitalAdded,
    };

    // CAS on balance - the one field the live trading pipeline can change
    // underneath this read (closePositionCore.ts credits it via an atomic
    // $inc on trade close). A plain load+mutate+save here would write a
    // stale in-memory balance and silently discard that $inc if a trade
    // closed in the gap; if the CAS misses, skip this cycle's
    // mutation entirely rather than risk that - the next scheduled scaling
    // run (or day rollover) picks the account back up unharmed.
    const updated = await TradingAccount.findOneAndUpdate(
      { _id: accountId, balance: account.balance },
      { $set: set, $inc: inc, $mul: { accountSize: ratio } },
      { new: true },
    );
    if (!updated) {
      logger.warn({ accountId }, 'evaluateScaling skipped a cycle - account balance changed concurrently');
      return account;
    }

    if (updated.balance !== account.balance) {
      await LedgerService.record({
        tradingAccountId: updated._id,
        type: 'ACCOUNT_RESIZE',
        amount: updated.balance - account.balance,
        balanceAfter: updated.balance,
        description: `Scaling plan grew the account to ${updated.accountSize}`,
      });
    }

    if (eligibility.eligible) {
      await AuditService.log({
        actorId: String(updated.userId),
        action: 'rule_engine.account_scaled',
        targetType: 'TradingAccount',
        targetId: String(updated._id),
        metadata: { newAccountSize: updated.accountSize, newProfitSplit: updated.profitSplit, scalingLevel: updated.scalingLevel, growthPercent },
      });

      const detail = `size increased to $${updated.accountSize.toLocaleString('en-US')} at ${updated.profitSplit}% profit split`;

      await NotificationService.create({
        userId: String(updated.userId),
        audience: 'trader',
        category: 'account_scaled',
        title: 'Your account was scaled up!',
        message: `Account ${updated.accountNumber} grew ${growthPercent.toFixed(1)}% with no rule violations this cycle - ${detail}.`,
        link: `/dashboard?account=${updated._id}`,
      });

      await notifyAccountEmail(updated.userId, 'scaled', updated.accountNumber, detail);

      emitToSocketBus('account:scaled', {
        accountId: String(updated._id),
        accountSize: updated.accountSize,
        profitSplit: updated.profitSplit,
        scalingLevel: updated.scalingLevel,
      });
    }

    return updated;
  },

  /** Resets the daily-loss baseline; run once per server day per active account. */
  async rolloverDailyBaseline(accountId: string): Promise<void> {
    // An aggregation-pipeline update lets dayStartEquity be set from
    // whatever equity is in the DB at write time ('$equity' references the
    // document's own current field server-side) rather than a value read
    // into memory earlier and saved back - closing the same load+save race
    // the scaling/resize fixes close for balance (see evaluateScaling,
    // upgradeDowngradeAccount).
    await TradingAccount.findOneAndUpdate({ _id: accountId, status: 'active' }, [
      { $set: { dayStartEquity: '$equity', dayStartDate: dayKeyFromDate(new Date()) } },
    ]);
  },

  /** Read-only snapshot of every rule metric, for the trader-facing Rule Tracker UI. */
  async getAccountRuleStatus(accountId: string) {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw new Error(`TradingAccount ${accountId} not found`);

    const dailyLoss = checkDailyLoss(account.equity, account.dayStartEquity, account.ruleSet.dailyLossPercent);
    const totalLoss = checkTotalLoss(account.equity, account.initialBalance, account.ruleSet.totalLossPercent);

    const targetPercent =
      account.phase === 'phase_1' ? account.ruleSet.profitTargetPhase1 : account.ruleSet.profitTargetPhase2 ?? 0;
    // Balance, not equity - must match evaluateAccount's actual gate above,
    // which uses realized balance with a flat book (see the comment there).
    // Using equity here previously showed "target reached" on floating
    // profit from a still-open position, when the engine wouldn't actually
    // advance the account until that position closed.
    const profitTarget = checkProfitTarget(account.balance, account.phaseStartBalance, targetPercent);

    // Funded instant_funding/live accounts are checked against the current
    // scaling cycle window (matching evaluateAccount's actual enforcement
    // above) - phaseStartedAt is their original funding date and would make
    // this display disagree with what's actually enforced.
    const consistencyWindowStart =
      account.phase === 'funded' && (account.accountKind === 'instant_funding' || account.accountKind === 'live') && account.scalingCycleStartAt
        ? account.scalingCycleStartAt
        : account.phaseStartedAt;
    const dailyProfits = await getDailyProfits(accountId, consistencyWindowStart);
    const consistency = checkConsistencyRule(dailyProfits, account.ruleSet.consistencyRulePercent);

    const tradeDayKeys = await getTradingDayKeys(accountId, account.phaseStartedAt);

    return {
      dailyLoss,
      totalLoss,
      profitTarget,
      consistency,
      tradingDays: { completed: new Set(tradeDayKeys).size, required: account.ruleSet.minTradingDays },
      phase: account.phase,
      status: account.status,
      payoutEligible: account.payoutEligible,
    };
  },

  /**
   * Admin override: advances an account past its current phase regardless
   * of profit target, consistency rule, or minimum trading days - for a
   * trader who's earned it in every way that matters (profit, real trading
   * activity) but is stuck behind a rule that's working exactly as
   * designed, not broken. Runs the identical advanceAccountPhase side
   * effects as a normal pass (certificates, notifications, emails, scaling
   * seed on funding) so the trader's experience is indistinguishable from
   * clearing it themselves - the only difference is this audit entry,
   * which is what actually distinguishes "cleared" from "waived" for
   * anyone reviewing the account's history later.
   */
  async adminForceAdvancePhase(accountId: string, adminId: string, reason: string): Promise<ITradingAccount> {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw new Error(`TradingAccount ${accountId} not found`);
    if (account.status !== 'active') throw new Error(`Account is ${account.status}, not active - cannot advance`);
    if (account.phase === 'funded') throw new Error('Account is already funded');

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'rule_engine.admin_forced_phase_advance',
      targetType: 'TradingAccount',
      targetId: accountId,
      metadata: { fromPhase: account.phase, reason },
    });

    // Returns the SUCCESSOR account (the trader's new active account for
    // the next stage) - the account passed in is now locked as PASSED.
    const successor = await advanceAccountPhase(account);
    if (!successor) throw new Error('Account was advanced concurrently - refresh and check its successor');
    return successor;
  },
};
