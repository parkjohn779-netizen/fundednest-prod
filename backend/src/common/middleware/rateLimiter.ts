import rateLimit, { ipKeyGenerator, Options } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import IORedis from 'ioredis';
import type { Request } from 'express';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { redisConnectionOptions } from '../../config/redis';

// Its own connection, because the shared one waits forever while Redis is down
// and a login must not hang on a rate limit counter. The timeout fails the
// command instead, and passOnStoreError lets the request through.
let limiterRedis: IORedis | null = null;
function limiterConnection(): IORedis {
  if (!limiterRedis) {
    limiterRedis = new IORedis({ ...redisConnectionOptions, maxRetriesPerRequest: 1, commandTimeout: 500 });
    limiterRedis.on('error', (err) => logger.warn({ err }, 'Rate limiter Redis error'));
  }
  return limiterRedis;
}

/**
 * Counters live in Redis in production so a deploy doesn't reset login
 * lockouts and a second replica can't double every limit. Other environments
 * keep the in-memory store, so tests and local work need no Redis.
 */
function limiter(name: string, options: Partial<Options>) {
  const useRedis = env.NODE_ENV === 'production' || env.RATE_LIMIT_REDIS === 'true';
  return rateLimit({
    ...options,
    ...(useRedis
      ? {
          passOnStoreError: true,
          store: new RedisStore({
            prefix: `rl:${name}:`,
            sendCommand: (command: string, ...args: string[]) => limiterConnection().call(command, ...args) as never,
          }),
        }
      : {}),
  });
}

// Outer backstop applied to every single request app-wide, on top of
// whichever route-specific limiter (if any) also applies - so this has to
// stay above what real usage from one IP can generate, not just above what
// one abusive route needs. 600/15min (40/min) was already less than
// tradingRateLimiter alone allows for a single active trader (120/min), and
// with dashboard polling, notifications, and market data layered on top,
// a handful of real users sharing an IP (carrier-grade NAT - common on
// Indian mobile networks - or office/campus NAT) exhausts it in minutes.
// Confirmed in prod: a real user's browser got this exact default 429
// message (byte-for-byte, before it had a custom `message` here) on
// ordinary traffic, not a login retry storm. Route-specific limiters
// (auth, payment, trading, contact, ads-lead) remain the actual abuse
// defense; this is now sized to almost never be the thing that fires.
export const globalRateLimiter = limiter('global', {
  windowMs: 15 * 60 * 1000,
  limit: 3000,
  standardHeaders: true,
  legacyHeaders: false,
});

// Wide, per-IP net over the whole auth surface. This used to be the only
// auth rate limit (cap 20/15min per IP), which broke login for every
// legitimate user sharing a public IP - carrier-grade NAT on Indian mobile
// networks and office/campus NAT both routinely put dozens of unrelated
// people behind one address, so their combined ordinary attempts (mistyped
// passwords, page reloads) blew through a 20-request budget that was sized
// for a single actor. This limiter now exists only to catch raw
// scripted/DoS-style abuse from one address; the actual brute-force defense
// is accountRateLimiter below, which is immune to IP sharing because it
// keys on the credential being attacked rather than the caller's address.
export const authRateLimiter = limiter('auth', {
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many auth attempts, try again later' },
});

/**
 * Per-credential rate limiter for auth endpoints - keys on a field in the
 * request body (email, challengeToken, reset token) so many different real
 * users behind a shared IP each get their own budget, while repeated
 * attempts against one specific account/token are still capped no matter
 * how many different source IPs they're spread across.
 */
function accountRateLimiter(name: string, field: string, limit: number) {
  return limiter(name, {
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, code: 'RATE_LIMITED', message: 'Too many attempts, try again later' },
    keyGenerator: (req: Request) => {
      const raw = req.body?.[field];
      const value = typeof raw === 'string' ? raw.trim().toLowerCase() : null;
      return value || ipKeyGenerator(req.ip ?? 'unknown');
    },
  });
}

// Login counts failures only, and per email+IP: counting every request per
// email let anyone lock a trader or admin out with ten junk attempts. The
// second limiter still caps a guess spread across many addresses, at a level
// a single stranger is unlikely to reach by accident.
const FAILED_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginEmail = (req: Request) => (typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown');
const loginLimitedMessage = { success: false, code: 'RATE_LIMITED', message: 'Too many attempts, try again later' };

export const loginAccountRateLimiter = limiter('login', {
  windowMs: FAILED_LOGIN_WINDOW_MS,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: loginLimitedMessage,
  keyGenerator: (req: Request) => `${loginEmail(req)}|${ipKeyGenerator(req.ip ?? 'unknown')}`,
});

export const loginTargetRateLimiter = limiter('login-target', {
  windowMs: FAILED_LOGIN_WINDOW_MS,
  limit: 100,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: loginLimitedMessage,
  keyGenerator: loginEmail,
});

export const registerAccountRateLimiter = accountRateLimiter('register', 'email', 5);
export const twoFactorAccountRateLimiter = accountRateLimiter('twoFactor', 'challengeToken', 10);
export const forgotPasswordAccountRateLimiter = accountRateLimiter('forgotPassword', 'email', 5);
export const resetPasswordAccountRateLimiter = accountRateLimiter('resetPassword', 'token', 10);

export const verificationEmailRateLimiter = limiter('verify-email', {
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many emails requested, try again later' },
});

export const paymentRateLimiter = limiter('payment', {
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

export const tradingRateLimiter = limiter('trading', {
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

// The contact form is unauthenticated and reachable by anyone (including
// bots) - a low per-IP cap keeps it from becoming a spam vector into the
// admin dashboard.
export const contactRateLimiter = limiter('contact', {
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many messages sent, please try again later' },
});

// The /ads landing page form is unauthenticated and its whole purpose is to
// receive traffic from a paid Meta ad, so bursts of genuine submissions from
// distinct visitors are expected - this caps repeat submissions from a
// single IP rather than overall throughput.
export const adsLeadRateLimiter = limiter('ads', {
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many submissions, please try again later' },
});
