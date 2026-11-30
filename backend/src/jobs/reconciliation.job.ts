import { Queue, Worker } from 'bullmq';
import { redisConnectionOptions } from '../config/redis';
import { logger } from '../config/logger';
import { TradingAccount } from '../models/TradingAccount';
import { Trade } from '../models/Trade';
import { Position } from '../models/Position';
import { AuditService } from '../modules/audit/audit.service';
import { AuditLog } from '../models/AuditLog';
import { LedgerEntry } from '../models/LedgerEntry';
import { LedgerService } from '../modules/ledger/ledger.service';
import { notifyAdmins } from '../modules/notifications/adminAlert';
import { PaymentsService } from '../modules/payments/payments.service';
import { forceCloseAllOpenPositions } from '../modules/trading/closePositionCore';
import { dayKeyFromDate } from '../modules/rule-engine/tradingDays.rules';

const QUEUE_NAME = 'reconciliation';

/** Cent-level tolerance. Balance $incs are not rounded but ledger entries are, so a long-lived account can show small drift that is rounding, not loss. */
const DRIFT_TOLERANCE = 0.01;

/** A close normally settles within milliseconds; this just avoids reporting one that is in flight right now. */
const SETTLEMENT_GRACE_MS = 2 * 60 * 1000;

/** Accounts that passed before successors existed legitimately have none. */
const FRESH_ACCOUNT_LIFECYCLE_START = new Date('2026-08-14T00:00:00.000Z');

export const reconciliationQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOptions });

export async function scheduleReconciliation(): Promise<void> {
  await reconciliationQueue.add(
    'reconcile',
    {},
    {
      repeat: { every: 10 * 60 * 1000 }, // every 10 minutes
      jobId: 'reconciliation-cron',
    },
  );
}

interface Discrepancy {
  accountId: string;
  accountNumber: string;
  check: string;
  detail: Record<string, unknown>;
}

/**
 * Conservative invariant sweep over live accounts. Detects and REPORTS -
 * never auto-corrects: silently rewriting financial records is exactly the
 * failure mode a reconciliation layer exists to catch, so every hit
 * produces an immutable audit entry plus an admin alert and nothing else.
 *
 * Checks are deliberately limited to invariants that hold unconditionally,
 * so a quiet run means something. Balance-vs-trade-ledger equality is only
 * asserted for accounts with no post-trade admin adjustments (payouts,
 * resets, resizes all legitimately move balance outside the trade stream -
 * those accounts are skipped rather than false-alarmed).
 */
export async function runReconciliationSweep(): Promise<Discrepancy[]> {
  const accounts = await TradingAccount.find({ status: 'active' })
    .select('accountNumber balance equity highestEquity dayStartDate initialBalance')
    .lean();

  const discrepancies: Discrepancy[] = [];
  const todayKey = dayKeyFromDate(new Date());

  for (const account of accounts) {
    const accountId = String(account._id);

    // Invariant 1: with a flat book, equity must equal balance - floating
    // PnL is the only thing allowed to separate them.
    const openCount = await Position.countDocuments({ tradingAccountId: account._id, status: 'open' });
    if (openCount === 0 && Math.abs(account.equity - account.balance) > DRIFT_TOLERANCE) {
      discrepancies.push({
        accountId,
        accountNumber: account.accountNumber,
        check: 'equity_vs_balance_flat_book',
        detail: { equity: account.equity, balance: account.balance, diff: account.equity - account.balance },
      });
    }

    // Invariant 2: the high-water mark can never sit below current equity.
    if (account.equity - account.highestEquity > DRIFT_TOLERANCE) {
      discrepancies.push({
        accountId,
        accountNumber: account.accountNumber,
        check: 'highest_equity_below_equity',
        detail: { equity: account.equity, highestEquity: account.highestEquity },
      });
    }

    // Invariant 3: the daily-loss baseline must have rolled over today -
    // a stale dayStartDate means the rollover job missed this account and
    // its daily-loss rule is evaluating against the wrong day's baseline.
    if (account.dayStartDate && account.dayStartDate !== todayKey) {
      discrepancies.push({
        accountId,
        accountNumber: account.accountNumber,
        check: 'daily_baseline_not_rolled_over',
        detail: { dayStartDate: account.dayStartDate, expected: todayKey },
      });
    }

    // Invariant 5: the formal ledger must derive exactly the stored
    // balance. This is the strongest financial check in the system - it
    // catches any balance movement that bypassed the ledger, in either
    // direction. Skipped for accounts with no ledger yet (inception runs
    // lazily below), never silently corrected.
    const ledgerCount = await LedgerEntry.countDocuments({ tradingAccountId: account._id });
    if (ledgerCount === 0) {
      await LedgerService.ensureInception(account._id);
    } else {
      const derived = await LedgerService.derivedBalance(account._id);
      if (Math.abs(derived - account.balance) > DRIFT_TOLERANCE) {
        discrepancies.push({
          accountId,
          accountNumber: account.accountNumber,
          check: 'ledger_vs_balance',
          detail: { derivedBalance: derived, storedBalance: account.balance, drift: derived - account.balance, entries: ledgerCount },
        });
      }
    }

    // Invariant 4: balance must equal the last trade's recorded
    // balanceAfter - but ONLY when no balance-moving admin action
    // (payout, reset, resize, adjustment) happened after that trade, which
    // the audit-count guard below establishes.
    const lastTrade = await Trade.findOne({ tradingAccountId: account._id }).sort({ createdAt: -1 }).select('balanceAfter createdAt').lean();
    if (lastTrade && typeof lastTrade.balanceAfter === 'number') {
      const drift = Math.abs(account.balance - lastTrade.balanceAfter);
      if (drift > DRIFT_TOLERANCE) {
        // Any audited action targeting this account after its last trade
        // (payout mark-paid, reset, resize, admin adjustment, scaling)
        // legitimately moves balance outside the trade stream - skip
        // rather than false-alarm. A capped/no-audit path moving balance
        // would still be caught on accounts with no such entries.
        // This sweep's own warnings don't count, or a real drift would be
        // reported once and then silence itself.
        const adminMoves = await AuditLog.countDocuments({
          targetId: accountId,
          action: { $ne: 'reconciliation.warning' },
          createdAt: { $gt: lastTrade.createdAt },
        });
        if (adminMoves === 0) {
          discrepancies.push({
            accountId,
            accountNumber: account.accountNumber,
            check: 'balance_vs_last_trade',
            detail: { balance: account.balance, lastTradeBalanceAfter: lastTrade.balanceAfter, drift },
          });
        }
      }
    }
  }

  // Invariant 6: every close credits the balance. Checked from the position
  // side, across every account status, because a lost credit leaves ledger
  // and balance in agreement and none of the checks above can see it.
  const settlementCutoff = new Date(Date.now() - SETTLEMENT_GRACE_MS);
  const unsettled = await Position.find({ settlementPending: true, updatedAt: { $lt: settlementCutoff } }).select('tradingAccountId pnl symbol').lean();
  for (const position of unsettled) {
    const owner = await TradingAccount.findById(position.tradingAccountId).select('accountNumber').lean();
    discrepancies.push({
      accountId: String(position.tradingAccountId),
      accountNumber: owner?.accountNumber ?? 'unknown',
      check: 'position_settlement_incomplete',
      detail: { positionId: String(position._id), symbol: position.symbol, pnl: position.pnl },
    });
  }

  // Invariant 7: a passed account has a successor. Provisioning runs after
  // the pass is claimed, so a failure there strands a trader with nothing.
  const stranded = await TradingAccount.find({
    status: 'passed',
    successorAccountId: { $exists: false },
    passedAt: { $gte: FRESH_ACCOUNT_LIFECYCLE_START, $lt: settlementCutoff },
  })
    .select('accountNumber')
    .lean();
  for (const account of stranded) {
    discrepancies.push({ accountId: String(account._id), accountNumber: account.accountNumber, check: 'passed_without_successor', detail: {} });
  }

  for (const d of discrepancies) {
    await AuditService.log({
      actorRole: 'system',
      action: 'reconciliation.warning',
      targetType: 'TradingAccount',
      targetId: d.accountId,
      metadata: { check: d.check, ...d.detail },
    });
  }

  if (discrepancies.length > 0) {
    await notifyAdmins({
      title: `Reconciliation found ${discrepancies.length} discrepanc${discrepancies.length === 1 ? 'y' : 'ies'}`,
      message: discrepancies
        .slice(0, 5)
        .map((d) => `${d.accountNumber}: ${d.check}`)
        .join('; ') + (discrepancies.length > 5 ? ` (+${discrepancies.length - 5} more)` : ''),
      severity: 'high',
      link: '/admin/accounts',
    });
  }

  return discrepancies;
}

/**
 * A breach close refuses to run without a fresh quote, so a breach on a live
 * symbol can leave positions on a closed or stalled one still open. Retried
 * here until the market returns. Exported for tests.
 */
export async function retryBreachedAccountCloses(): Promise<void> {
  const accountIds = await Position.distinct('tradingAccountId', { status: 'open' });
  const breached = await TradingAccount.find({ _id: { $in: accountIds }, status: 'breached' }).select('_id').lean();
  for (const account of breached) {
    await forceCloseAllOpenPositions(String(account._id), 'account_breach');
  }
}

export function startReconciliationWorker(): Worker {
  return new Worker(
    QUEUE_NAME,
    async () => {
      // Isolated so a failure in one can never stop the other running.
      await PaymentsService.retryStuckProvisioning().catch((err) => logger.error({ err }, 'Provisioning retry sweep failed'));
      await retryBreachedAccountCloses().catch((err) => logger.error({ err }, 'Retrying breached account closes failed'));
      const found = await runReconciliationSweep();
      logger.info({ discrepancies: found.length }, 'Reconciliation sweep complete');
    },
    { connection: redisConnectionOptions },
  );
}
