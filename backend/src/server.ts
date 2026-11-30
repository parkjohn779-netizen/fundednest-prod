import http from 'http';
import { Worker } from 'bullmq';
import { env } from './config/env';
import { logger } from './config/logger';
import { initSentry, captureException } from './config/sentry';
import { connectDatabase, disconnectDatabase } from './config/database';
import { createApp } from './app';
import { initSockets } from './sockets';
import { marketDataService } from './modules/market-data/marketData.service';
import { notifyAdmins } from './modules/notifications/adminAlert';
import { startPositionMonitor } from './modules/trading/positionMonitor';
import { startWebhookDelivery } from './modules/api-keys/webhookDelivery.service';
import { scheduleDailyRollover, startDailyRolloverWorker } from './jobs/dailyRollover.job';
import { scheduleFraudSweep, startFraudSweepWorker } from './jobs/fraudSweep.job';
import { scheduleAccountScaling, startAccountScalingWorker } from './jobs/accountScaling.job';
import { schedulePendingOrderExpiry, startPendingOrderExpiryWorker } from './jobs/pendingOrderExpiry.job';
import { scheduleWeekendHoldingCheck, startWeekendHoldingCheckWorker } from './jobs/weekendHoldingCheck.job';
import { scheduleWeekendClose, startWeekendCloseWorker } from './jobs/weekendClose.job';
import { scheduleReconciliation, startReconciliationWorker } from './jobs/reconciliation.job';
import { startEmailWorker } from './modules/notifications/email.worker';
import { EMAIL_QUEUE_NAME } from './modules/notifications/email.service';

/** Inside the stack's stop_grace_period, so the process exits cleanly before Swarm kills it. */
const SHUTDOWN_DEADLINE_MS = 25_000;

async function main() {
  initSentry();

  process.on('uncaughtException', (err) => {
    logger.error({ err }, 'Uncaught exception');
    captureException(err);
  });
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled promise rejection');
    captureException(reason);
  });

  await connectDatabase();

  if (env.NODE_ENV === 'production' && !env.SMTP_HOST) {
    logger.error('SMTP_HOST is not set - no email will be sent, including credentials and payout notices');
    void notifyAdmins({ title: 'Email is not configured', message: 'SMTP_HOST is not set, so no email is being sent.', severity: 'critical' });
  }

  const app = createApp();
  const httpServer = http.createServer(app);
  // Node leaves Nagle's algorithm on by default, which can hold a small
  // outbound write (a single quote tick is ~100 bytes) for tens of ms
  // waiting to coalesce with more data before sending - the opposite of
  // what a real-time price feed wants. Disabling it per-connection here
  // covers every accepted socket, including the WebSocket upgrade
  // connections Socket.IO uses for the live tick stream.
  httpServer.on('connection', (socket) => socket.setNoDelay(true));
  const io = initSockets(httpServer);

  // Listen before market data comes online, not after. /api/health is a
  // static 200 with no dependency on it, but marketDataService.start()
  // hydrates candle history from the database and connects to the live
  // feed - both can legitimately take longer than the deploy healthcheck's
  // tolerance (start_period + retries*interval) once there's enough
  // history accumulated, which previously caused a real production outage:
  // Swarm killed the container as "unhealthy" before it ever finished
  // booting, in an endless restart loop. Every consumer of market data
  // already degrades gracefully when it isn't ready yet (getFreshQuote
  // returns undefined, getCandles returns whatever's in the aggregator),
  // so there's no correctness reason to gate the listener on it.
  httpServer.listen(env.PORT, () => {
    logger.info(`FundedNest API listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  try {
    await marketDataService.start();
  } catch (err) {
    // marketDataService.start() only throws when every configured provider,
    // including mock, fails to start (production has mock fallback
    // disabled, so a total real-feed outage at boot hits this). Letting
    // that reach main()'s own top-level .catch() would process.exit(1) an
    // HTTP server that's already listening and already passed its health
    // check - killing account management, auth, and every other endpoint
    // that has nothing to do with live prices, on a loop, every time Swarm
    // restarts it. Trading-specific code already refuses to act without a
    // fresh quote (getFreshQuote returns undefined), so the right response
    // to "market data is totally down" is a loud, standing alert - not
    // taking the whole API offline with it.
    logger.error({ err }, 'Market data failed to start - continuing without it; trading is halted until this is resolved');
    captureException(err);
    void notifyAdmins({
      title: 'Market data failed to start',
      message: 'Market data failed to start entirely at boot - trading is halted until this is resolved.',
      severity: 'critical',
      link: '/admin/broker-liquidity',
    });
  }
  startPositionMonitor();
  startWebhookDelivery();

  const workers: Worker[] = [
    startDailyRolloverWorker(),
    startFraudSweepWorker(),
    startAccountScalingWorker(),
    startPendingOrderExpiryWorker(),
    startWeekendHoldingCheckWorker(),
    startWeekendCloseWorker(),
    startReconciliationWorker(),
    startEmailWorker(),
  ];
  for (const worker of workers) {
    worker.on('failed', (job, err) => {
      logger.error({ err, queue: worker.name, jobId: job?.id }, 'Background job failed');
      captureException(err);
      // Each email has its own retries and its own worker logging.
      if (worker.name !== EMAIL_QUEUE_NAME) {
        void notifyAdmins({ title: `Background job failed: ${worker.name}`, message: err.message, severity: 'critical' });
      }
    });
  }
  await scheduleDailyRollover();
  await scheduleFraudSweep();
  await scheduleAccountScaling();
  await schedulePendingOrderExpiry();
  await scheduleWeekendHoldingCheck();
  await scheduleWeekendClose();
  await scheduleReconciliation();

  // A deploy must not cut a close between crediting the position and the
  // balance. New work stops first and the feed goes last, because a close
  // still in progress needs live quotes.
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}, shutting down gracefully`);
    setTimeout(() => process.exit(1), SHUTDOWN_DEADLINE_MS).unref();

    await io.close();
    await Promise.allSettled(workers.map((worker) => worker.close()));
    await marketDataService.stop();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error({ err }, 'Fatal error during startup');
  process.exit(1);
});
