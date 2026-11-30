import * as Sentry from '@sentry/node';
import { Express } from 'express';
import { env } from './env';
import { logger } from './logger';

let initialized = false;

/** No-op with a clear log line when SENTRY_DSN isn't set, so local dev never needs a Sentry account. */
export function initSentry(): void {
  if (!env.SENTRY_DSN) {
    logger.info('SENTRY_DSN not set — error tracking disabled');
    return;
  }

  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    tracesSampleRate: env.NODE_ENV === 'production' ? 0.1 : 0,
    // Request bodies can hold passwords and payout details.
    beforeSend(event) {
      if (event.request) {
        delete event.request.data;
        delete event.request.cookies;
        delete event.request.headers;
      }
      return event;
    },
  });
  initialized = true;
  logger.info('Sentry error tracking initialized');
}

/** Must be registered after all routes and before the final error handler (Sentry's own middleware convention). */
export function attachSentryErrorHandler(app: Express): void {
  if (!initialized) return;
  Sentry.setupExpressErrorHandler(app);
}

export function captureMessage(message: string, level: 'error' | 'fatal'): void {
  if (!initialized) return;
  Sentry.captureMessage(message, level);
}

export function captureException(err: unknown): void {
  if (!initialized) return;
  Sentry.captureException(err);
}
