import { IpLog } from '../../models/IpLog';
import { DeviceSession } from '../../models/DeviceSession';
import { FraudSignal } from '../../models/FraudSignal';
import { RiskScore } from '../../models/RiskScore';
import { User } from '../../models/User';
import { Trade } from '../../models/Trade';
import { getIpReputationProvider } from './ipReputation.provider';
import { checkSharedResource } from './multiAccount.rules';
import { checkAbnormalFrequency } from './frequency.rules';
import { checkCopyTradingPattern, checkIdenticalTradePattern } from './copyTrading.rules';
import { checkLatencyAbuse, checkTickManipulation } from '../rule-engine/executionAbuse.rules';
import { Position } from '../../models/Position';
import { computeRiskScore, SIGNAL_WEIGHTS } from './riskScore.service';
import { DetectedSignal, TradeSample } from './types';
import { NotificationService } from '../notifications/notification.service';
import { EmailService } from '../notifications/email.service';
import { renderUserSecurityEmail } from '../notifications/templates/userSecurity.template';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../../common/errors/AppError';

const LOOKBACK_HOURS = 24;
const LOOKBACK_MS = LOOKBACK_HOURS * 60 * 60 * 1000;

async function persistSignals(userId: string, signals: DetectedSignal[]): Promise<void> {
  if (signals.length === 0) return;

  await FraudSignal.insertMany(
    signals.map((s) => ({ userId, type: s.type, weight: s.weight, evidence: s.evidence })),
  );
}

export const FraudEngineService = {
  async recordIpLogin(userId: string, ip: string, context: 'login' | 'register' | 'trade' | 'payment' | 'admin_action') {
    const reputation = await getIpReputationProvider().lookup(ip);
    await IpLog.create({ userId, ip, context, ...reputation });
    return reputation;
  },

  /**
   * Runs the full detection sweep for a user: IP/device sharing, VPN/proxy,
   * frequency, and copy/identical trade correlation against other accounts
   * active on the same IP. Persists signals, recomputes the aggregate risk
   * score, and escalates to the admin review queue past the high threshold.
   */
  async evaluateUser(userId: string, tradingAccountId?: string): Promise<{ score: number; level: string }> {
    const since = new Date(Date.now() - LOOKBACK_MS);
    const signals: DetectedSignal[] = [];

    const recentIpLogs = await IpLog.find({ userId, createdAt: { $gte: since } }).sort({ createdAt: -1 }).lean();
    const latestIpLog = recentIpLogs[0];

    if (latestIpLog?.isVpn || latestIpLog?.isProxy || latestIpLog?.isTor) {
      signals.push({
        type: 'vpn_proxy_tor',
        weight: SIGNAL_WEIGHTS.vpn_proxy_tor,
        evidence: { ip: latestIpLog.ip, isVpn: latestIpLog.isVpn, isProxy: latestIpLog.isProxy, isTor: latestIpLog.isTor },
      });
    }

    if (latestIpLog) {
      const sameIpUsers = await IpLog.find({ ip: latestIpLog.ip, createdAt: { $gte: since } }).distinct('userId');
      const shared = checkSharedResource(sameIpUsers.map(String), 2);
      if (shared.flagged) {
        signals.push({
          type: 'multi_account_same_ip',
          weight: SIGNAL_WEIGHTS.multi_account_same_ip,
          evidence: { ip: latestIpLog.ip, distinctUserCount: shared.distinctUserCount },
        });
      }
    }

    const recentDeviceSessions = await DeviceSession.find({ userId, isRevoked: false }).sort({ lastUsedAt: -1 }).lean();
    const latestDevice = recentDeviceSessions[0];

    if (latestDevice) {
      const sameDeviceUsers = await DeviceSession.find({
        deviceFingerprint: latestDevice.deviceFingerprint,
        lastUsedAt: { $gte: since },
      }).distinct('userId');
      const shared = checkSharedResource(sameDeviceUsers.map(String), 1);
      if (shared.flagged) {
        signals.push({
          type: 'multi_account_same_device',
          weight: SIGNAL_WEIGHTS.multi_account_same_device,
          evidence: { deviceFingerprint: latestDevice.deviceFingerprint, distinctUserCount: shared.distinctUserCount },
        });
      }
    }

    if (tradingAccountId) {
      const openTrades = await Trade.find({ tradingAccountId, action: 'open', createdAt: { $gte: since } })
        .select('createdAt')
        .lean();
      const timestamps = openTrades.map((t) => t.createdAt.getTime());
      const frequency = checkAbnormalFrequency(timestamps, 1, 20);
      if (frequency.flagged) {
        signals.push({
          type: 'abnormal_frequency',
          weight: SIGNAL_WEIGHTS.abnormal_frequency,
          evidence: { tradesInWindow: frequency.tradesInWindow, windowMinutes: frequency.windowMinutes },
        });
      }

      const recentFills = await Trade.find({ tradingAccountId, action: 'open', createdAt: { $gte: since } })
        .select('executionLatencyMs')
        .lean();
      const latency = checkLatencyAbuse(recentFills.map((t) => t.executionLatencyMs).filter((l): l is number => typeof l === 'number'));
      if (latency.violated) {
        signals.push({
          type: 'latency_abuse',
          weight: SIGNAL_WEIGHTS.latency_abuse,
          evidence: { sampleCount: latency.sampleCount, belowThresholdCount: latency.belowThresholdCount, thresholdMs: latency.thresholdMs },
        });
      }

      const recentClosedPositions = await Position.find({ tradingAccountId, status: 'closed', closedAt: { $gte: since } })
        .select('openedAt closedAt')
        .lean();
      const holdDurations = recentClosedPositions
        .filter((p) => p.openedAt && p.closedAt)
        .map((p) => p.closedAt!.getTime() - p.openedAt!.getTime());
      const tickManipulation = checkTickManipulation(holdDurations);
      if (tickManipulation.violated) {
        signals.push({
          type: 'tick_manipulation',
          weight: SIGNAL_WEIGHTS.tick_manipulation,
          evidence: { rapidRoundTrips: tickManipulation.rapidRoundTrips, threshold: tickManipulation.threshold },
        });
      }

      if (latestIpLog) {
        const otherAccountsSameIp = await IpLog.find({
          ip: latestIpLog.ip,
          userId: { $ne: userId },
          createdAt: { $gte: since },
        }).distinct('userId');

        const mySample = await toTradeSamples(tradingAccountId, since);

        for (const otherUserId of otherAccountsSameIp.slice(0, 5).map(String)) {
          const otherTrades = await Trade.find({ userId: otherUserId, createdAt: { $gte: since } })
            .select('tradingAccountId')
            .distinct('tradingAccountId');

          for (const otherAccountId of otherTrades) {
            const otherSample = await toTradeSamples(String(otherAccountId), since);
            const identical = checkIdenticalTradePattern(mySample, otherSample);
            if (identical.flagged) {
              signals.push({
                type: 'identical_trade_pattern',
                weight: SIGNAL_WEIGHTS.identical_trade_pattern,
                evidence: { otherAccountId: String(otherAccountId), ...identical },
              });
              continue;
            }
            const copy = checkCopyTradingPattern(mySample, otherSample);
            if (copy.flagged) {
              signals.push({
                type: 'copy_trading',
                weight: SIGNAL_WEIGHTS.copy_trading,
                evidence: { otherAccountId: String(otherAccountId), ...copy },
              });
            }
          }
        }
      }
    }

    await persistSignals(userId, signals);

    const historicalSignals = await FraudSignal.find({ userId, createdAt: { $gte: since } }).lean();
    const result = computeRiskScore(
      historicalSignals.map((s) => ({ type: s.type, weight: s.weight, evidence: s.evidence })),
    );

    const inReviewQueue = result.level === 'high' || result.level === 'critical';

    // Fetched before the upsert below overwrites it - this is what tells us
    // whether this evaluation is *newly* escalating the user, as opposed to
    // the periodic fraud-sweep cron (every 15 min, every active user) just
    // re-confirming a risk score that was already flagged. Without this,
    // every already-flagged user re-triggers a fresh admin notification and
    // email on every single sweep forever (nothing ever clears
    // inReviewQueue except an admin suspending the user) - in production
    // this silently exhausted the SMTP account's entire daily send quota
    // within a couple of hours, blocking every other transactional email
    // (welcome, payout, breach, etc.) behind it for the rest of the day.
    const previousRiskScore = await RiskScore.findOne({ userId }).select('inReviewQueue').lean();
    const wasAlreadyInReviewQueue = previousRiskScore?.inReviewQueue ?? false;

    await RiskScore.findOneAndUpdate(
      { userId },
      { score: result.score, level: result.level, factors: result.factors, inReviewQueue, lastEvaluatedAt: new Date() },
      { upsert: true },
    );

    if (inReviewQueue && !wasAlreadyInReviewQueue) {
      const title = `High fraud risk detected (${result.score}/100)`;
      const message = `User ${userId} risk score is ${result.score} (${result.level}). Added to admin review queue.`;
      const link = `/admin/fraud-detection?userId=${userId}`;

      await NotificationService.create({
        userId,
        audience: 'admin',
        category: 'fraud_alert',
        title,
        message,
        link,
      });

      await AuditService.log({
        action: 'fraud_engine.review_queue_added',
        targetType: 'User',
        targetId: userId,
        metadata: { score: result.score, level: result.level },
      });
    }

    return { score: result.score, level: result.level };
  },

  async reviewSignal(signalId: string, adminId: string, outcome: 'confirmed' | 'dismissed') {
    const signal = await FraudSignal.findByIdAndUpdate(
      signalId,
      { reviewed: true, reviewedBy: adminId, reviewOutcome: outcome },
      { new: true },
    );
    if (!signal) throw AppError.notFound('Fraud signal not found');

    await AuditService.log({
      actorId: adminId,
      action: 'fraud_engine.signal_reviewed',
      targetType: 'FraudSignal',
      targetId: signalId,
      metadata: { outcome },
    });

    return signal;
  },

  /** `adminId` is omitted for a system-triggered suspension rather than an actual admin action - AuditService.log's actorId is optional for exactly this case, mirroring accounts.service.ts's setAccountLifecycleStatus. */
  async suspendUser(userId: string, adminId: string | undefined, reason: string, actorRole?: string) {
    if (actorRole && actorRole !== 'super_admin') {
      const target = await User.findById(userId).select('role').lean();
      if (target?.role === 'super_admin') throw AppError.forbidden('Only a super admin can suspend a super admin');
    }

    const user = await User.findByIdAndUpdate(userId, { status: 'suspended', $inc: { tokenVersion: 1 } }, { new: true });
    if (!user) throw AppError.notFound('User not found');

    await RiskScore.findOneAndUpdate({ userId }, { inReviewQueue: false });

    await AuditService.log({
      actorId: adminId,
      actorRole: adminId ? 'admin' : 'system',
      action: 'fraud_engine.user_suspended',
      targetType: 'User',
      targetId: userId,
      metadata: { reason },
    });

    await NotificationService.create({
      userId,
      audience: 'trader',
      category: 'system',
      title: 'Account suspended',
      message: `Your account has been suspended: ${reason}`,
    });

    await EmailService.send({
      to: user.email,
      subject: 'Your FundedNest account has been suspended',
      html: renderUserSecurityEmail('suspended', { traderName: user.fullName?.split(' ')[0], reason }),
    });

    return user;
  },

  /**
   * Atomic CAS on status:'suspended' - refuses to touch a 'banned' user, a
   * separate and more severe state not meant to be cleared by this action.
   */
  async reactivateUser(userId: string, adminId: string, reason?: string) {
    const user = await User.findOneAndUpdate(
      { _id: userId, status: 'suspended' },
      { $set: { status: 'active' } },
      { new: true },
    );
    if (!user) throw AppError.notFound('User not found or not currently suspended');

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'fraud_engine.user_reactivated',
      targetType: 'User',
      targetId: userId,
      metadata: { reason },
    });

    await NotificationService.create({
      userId,
      audience: 'trader',
      category: 'system',
      title: 'Account reactivated',
      message: `Your account has been reactivated${reason ? `: ${reason}` : ''}.`,
    });

    await EmailService.send({
      to: user.email,
      subject: 'Your FundedNest account has been reactivated',
      html: renderUserSecurityEmail('reactivated', { traderName: user.fullName?.split(' ')[0] }),
    });

    return user;
  },

  async getReviewQueue(page = 1, limit = 20) {
    const query = { inReviewQueue: true };
    const [items, total] = await Promise.all([
      RiskScore.find(query)
        .sort({ score: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('userId', 'fullName email'),
      RiskScore.countDocuments(query),
    ]);
    return { items, total };
  },
};

async function toTradeSamples(tradingAccountId: string, since: Date): Promise<TradeSample[]> {
  const trades = await Trade.find({ tradingAccountId, action: 'open', createdAt: { $gte: since } })
    .select('symbol side lotSize createdAt')
    .lean();

  return trades.map((t) => ({
    symbol: t.symbol,
    side: t.side,
    lotSize: t.lotSize,
    openedAtMs: t.createdAt.getTime(),
  }));
}
