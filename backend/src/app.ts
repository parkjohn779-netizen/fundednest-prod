import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import mongoose from 'mongoose';
import { env } from './config/env';
import { getAllowedOrigins } from './config/allowedOrigins';
import { logger } from './config/logger';
import { attachSentryErrorHandler } from './config/sentry';
import { globalRateLimiter } from './common/middleware/rateLimiter';
import { requestContext } from './common/middleware/requestContext';
import { getRedisConnection } from './config/redis';
import { notFoundHandler, errorHandler } from './common/middleware/errorHandler';
import { PaymentsController } from './modules/payments/payments.controller';

import authRoutes from './modules/auth/auth.routes';
import usersRoutes from './modules/users/users.routes';
import accountsRoutes from './modules/accounts/accounts.routes';
import pricingRoutes from './modules/pricing/pricing.routes';
import challengesRoutes from './modules/challenges/challenges.routes';
import paymentsRoutes from './modules/payments/payments.routes';
import tradingRoutes from './modules/trading/trading.routes';
import marketDataRoutes from './modules/market-data/marketData.routes';
import payoutRoutes from './modules/payouts/payout.routes';
import notificationRoutes from './modules/notifications/notification.routes';
import settingsRoutes from './modules/settings/settings.routes';
import riskEngineRoutes from './modules/risk-engine/riskEngine.routes';
import fraudEngineRoutes from './modules/fraud-engine/fraudEngine.routes';
import ruleEngineRoutes from './modules/rule-engine/ruleEngine.routes';
import apiKeyRoutes from './modules/api-keys/apiKey.routes';
import referralRoutes from './modules/referrals/referral.routes';
import certificateRoutes from './modules/certificates/certificate.routes';
import contactRoutes from './modules/contact/contact.routes';
import leadsRoutes from './modules/leads/leads.routes';
import analyticsRoutes from './modules/analytics/analytics.routes';
import supportRoutes from './modules/support/support.routes';
import statusRoutes from './modules/status/status.routes';
import kycRoutes from './modules/kyc/kyc.routes';

export function createApp(): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(
    helmet({
      // helmet's default Cross-Origin-Resource-Policy is `same-origin`,
      // which makes the browser DISCARD any cross-origin response from this
      // API - including a successful one with correct CORS headers. The
      // symptom is maximally unhelpful: preflight passes, the request
      // reaches the server, the server logs a 200, and the fetch still
      // fails with a bare `net::ERR_FAILED`.
      //
      // In production that is right and invisible, because nginx serves the
      // app and proxies /api under one origin so nothing is cross-origin.
      // In development the frontend is :3000 and this API is :4000, so
      // everything was - which is why the CORS config immediately below
      // deliberately allows any localhost port, and why that allowance
      // never actually worked.
      crossOriginResourcePolicy:
        env.NODE_ENV === 'production' ? { policy: 'same-origin' } : { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (env.NODE_ENV !== 'production' && /^http:\/\/localhost:\d+$/.test(origin)) return callback(null, true);
        if (getAllowedOrigins().includes(origin)) return callback(null, true);
        callback(new Error('Not allowed by CORS'));
      },
      credentials: true,
    }),
  );
  app.use(
    pinoHttp({
      logger,
      autoLogging: env.NODE_ENV === 'production',
      // pino-http's default req serializer logs the entire raw headers
      // object - without this, every authenticated request line in
      // production would contain the caller's live bearer JWT or trading
      // API key in cleartext, readable by anything with log access.
      redact: {
        paths: ['req.headers.authorization', 'req.headers["x-api-key"]', 'req.headers.cookie'],
        remove: true,
      },
    }),
  );

  // Stripe/Razorpay both require the raw request body to verify webhook
  // signatures, so these routes are registered before the global JSON
  // parser below. Stripe is legacy (kept only for historical payments);
  // Razorpay is the live gateway for all new checkouts.
  app.post('/api/payments/webhook/stripe', express.raw({ type: 'application/json' }), PaymentsController.stripeWebhook);
  app.post('/api/payments/webhook/razorpay', express.raw({ type: 'application/json' }), PaymentsController.razorpayWebhook);

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(requestContext);
  app.use(globalRateLimiter);

  app.get('/api/health', (_req, res) => res.status(200).json({ success: true, status: 'ok', timestamp: new Date().toISOString() }));

  // Readiness: distinct from liveness (/health) - checks the app can actually
  // serve traffic (DB connected), used by orchestrators to gate traffic
  // during startup/rolling deploys rather than just "process is running".
  // Redis is checked too, not just Mongo - BullMQ (rule-engine rollover,
  // fraud sweep) and Socket.IO's cross-instance adapter both depend on it,
  // so an instance with Redis down was previously reporting "ready" anyway.
  app.get('/api/ready', async (_req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    let redisReady = false;
    try {
      // Raced: with Redis down the ping would otherwise wait forever, and a
      // readiness check that hangs tells the caller nothing.
      const timeout = new Promise<string>((resolve) => setTimeout(() => resolve('TIMEOUT'), 2000).unref());
      redisReady = (await Promise.race([getRedisConnection().ping(), timeout])) === 'PONG';
    } catch {
      redisReady = false;
    }
    const ready = dbReady && redisReady;
    res.status(ready ? 200 : 503).json({
      success: ready,
      status: ready ? 'ready' : 'not_ready',
      db: mongoose.connection.readyState,
      redis: redisReady,
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/accounts', accountsRoutes);
  app.use('/api/pricing', pricingRoutes);
  app.use('/api/challenges', challengesRoutes);
  app.use('/api/payments', paymentsRoutes);
  app.use('/api/trading', tradingRoutes);
  app.use('/api/market-data', marketDataRoutes);
  app.use('/api/payouts', payoutRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/risk-engine', riskEngineRoutes);
  app.use('/api/fraud-engine', fraudEngineRoutes);
  app.use('/api/rule-engine', ruleEngineRoutes);
  app.use('/api/api-keys', apiKeyRoutes);
  app.use('/api/referrals', referralRoutes);
  app.use('/api/certificates', certificateRoutes);
  app.use('/api/contact', contactRoutes);
  app.use('/api/leads', leadsRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/support', supportRoutes);
  app.use('/api/status', statusRoutes);
  app.use('/api/kyc', kycRoutes);

  app.use(notFoundHandler);
  attachSentryErrorHandler(app);
  app.use(errorHandler);

  return app;
}
