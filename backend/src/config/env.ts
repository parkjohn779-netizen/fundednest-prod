import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  API_BASE_URL: z.string().default('http://localhost:4000'),
  CLIENT_URL: z.string().default('http://localhost:3000'),
  ADMIN_URL: z.string().default('http://localhost:3000/admin'),
  // Comma-separated list of extra origins allowed alongside CLIENT_URL/
  // ADMIN_URL - see config/allowedOrigins.ts. Used to keep a previous domain
  // fully working (CORS + Socket.IO) after moving the canonical site to a
  // new one, without which every authenticated request from that origin
  // would be silently CORS-rejected.
  ADDITIONAL_ALLOWED_ORIGINS: z.string().optional().default(''),

  MONGO_URI: z.string().min(1, 'MONGO_URI is required'),

  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),
  REDIS_PASSWORD: z.string().optional().default(''),

  JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET must be at least 16 chars'),
  JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 chars'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),

  BCRYPT_SALT_ROUNDS: z.coerce.number().default(12),
  COOKIE_SECRET: z.string().default('dev_cookie_secret'),

  // Legacy - kept only so historical Stripe payments can still be refunded.
  // All new checkouts go through Razorpay (below).
  STRIPE_SECRET_KEY: z.string().optional().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(''),
  STRIPE_PUBLISHABLE_KEY: z.string().optional().default(''),

  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),

  MARKET_DATA_PROVIDER: z.enum(['mock', 'oanda', 'twelvedata', 'polygon', 'hybrid', 'metaapi']).default('mock'),
  // Only used when MARKET_DATA_PROVIDER=hybrid: which provider serves the
  // forex/metals symbols (crypto always goes to Binance's free public feed
  // in hybrid mode - see hybridProvider.ts/binanceProvider.ts).
  MARKET_DATA_FX_PROVIDER: z.enum(['oanda', 'twelvedata', 'polygon', 'metaapi']).default('twelvedata'),
  OANDA_API_KEY: z.string().optional().default(''),
  OANDA_ACCOUNT_ID: z.string().optional().default(''),
  OANDA_ENV: z.enum(['practice', 'live']).default('practice'),
  TWELVE_DATA_API_KEY: z.string().optional().default(''),
  // A scoped account access token (reader role, narrowed to this one
  // account) is safer here than the broad admin API token - see
  // metaApiProvider.ts.
  META_API_TOKEN: z.string().optional().default(''),
  META_API_ACCOUNT_ID: z.string().optional().default(''),
  // Delay between historical-backfill REST calls, one per symbol.
  //
  // Now sized for the Twelve Data Pro 610 plan actually in use: 610 credits
  // per minute is ~10/second, and seeding is 31 symbols x 3 tiers = 93
  // requests. At 100ms that completes in ~9s and peaks at 10/s, comfortably
  // inside the minute budget with the rest left for the live feed. The old
  // 8s default was sized for the free tier's 8-credits-per-MINUTE cap and
  // would have taken over 12 minutes to fill the charts.
  MARKET_DATA_HISTORICAL_STAGGER_MS: z.coerce.number().default(100),
  // When false, the synthetic mock feed is removed from the failover chain:
  // if every real provider is down, quotes go stale and trading halts
  // (orders/closes reject on "no live quote", SL/TP stop firing) instead of
  // real positions executing against simulated prices.
  //
  // The DEFAULT IS ENVIRONMENT-DEPENDENT, resolved below: off in
  // production, on everywhere else. It used to default to `true`
  // everywhere, with a comment saying to set it false anywhere real money
  // is at stake - which makes the safe configuration the one you have to
  // remember, and the dangerous one what you get by forgetting. On a
  // product that pays out real money against these fills, a silent
  // fallback to invented prices is the worst failure mode available: it
  // does not look like an outage, it looks like trading.
  //
  // An explicit "true" still turns it on in production for anyone who
  // genuinely wants it.
  MARKET_DATA_ALLOW_MOCK_FALLBACK: z.string().optional(),
  /**
   * Controls the PriceAuthority migration:
   *   off    - legacy provider path only (pre-migration behavior, instant rollback)
   *   shadow - legacy stays AUTHORITATIVE; the authority runs alongside and
   *            every disagreement is recorded. Zero behavior change.
   *   on     - the authority serves all consumers.
   * Defaults to `shadow`: it changes nothing observable while producing the
   * evidence needed to justify flipping to `on`.
   */
  PRICE_AUTHORITY_MODE: z.enum(['off', 'shadow', 'on']).optional().default('shadow'),
  /**
   * Providers that may be CONNECTED and MEASURED but must never be promoted
   * to serve prices, whatever their health.
   *
   * buildFallbackOrder otherwise adds any provider that has credentials to
   * the failover chain - so merely supplying a key to benchmark a candidate
   * would silently make it a promotion target during an outage. That is the
   * opposite of an evaluation: a feed under assessment must not be able to
   * start pricing real customer orders because the incumbent hiccuped.
   *
   * Defaults to metaapi, which is exactly the provider currently under
   * evaluation. Emptying this is a deliberate act of promotion.
   */
  MARKET_DATA_OBSERVATIONAL_PROVIDERS: z.string().optional().default('metaapi'),
  POLYGON_API_KEY: z.string().optional().default(''),

  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  EMAIL_FROM: z.string().default('FundedNest <contact@fundednest.in>'),

  IPQUALITYSCORE_API_KEY: z.string().optional().default(''),
  // Powers the news-trading-restriction rule with a real economic calendar.
  // Without either of these, high-impact-news trading is never actually
  // blocked - see newsCalendarProvider.ts. FINANCE_FLOW_API_KEY (free tier,
  // cached) is preferred over FINNHUB_API_KEY (requires a paid Finnhub plan
  // for calendar access) when both are set.
  FINNHUB_API_KEY: z.string().optional().default(''),
  FINANCE_FLOW_API_KEY: z.string().optional().default(''),

  // A payout's reviewer may not also mark it paid. Set to "true" only while a
  // single operator genuinely runs both steps.
  PAYOUT_ALLOW_SINGLE_OPERATOR: z.string().optional().default('false'),

  // ===== Monitoring =====
  SENTRY_DSN: z.string().optional().default(''),
  // Base64 of 32 random bytes. When set, new 2FA secrets are encrypted at rest.
  // Losing it locks out everyone whose secret was encrypted with it.
  FIELD_ENCRYPTION_KEY: z.string().optional().default(''),

  // Rate limits use Redis in production anyway. Set to "true" to test it elsewhere.
  RATE_LIMIT_REDIS: z.string().optional().default('false'),

  // Slack-compatible incoming webhook for high and critical alerts.
  ALERT_WEBHOOK_URL: z.string().optional().default(''),

  SEED_ADMIN_EMAIL: z.string().default('admin@fundednest.in'),
  SEED_ADMIN_PASSWORD: z.string().default('ChangeMe123!'),

  // Pabbly Connect webhook URL that forwards /ads landing-page form
  // submissions into a Google Sheet. Optional: a lead is always persisted
  // to AdLead first regardless, so leaving this unset just skips the
  // sheet-forwarding step instead of failing submissions.
  PABBLY_ADS_WEBHOOK_URL: z.string().optional().default(''),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

/**
 * Whether the synthetic mock feed may stand in for a dead provider.
 *
 * Resolved after parsing because the default depends on NODE_ENV, and zod
 * cannot read a sibling field while validating one. Pure, and exported, so
 * the rule can be tested without booting the module under a particular
 * NODE_ENV - the same reason findUnsafeProductionSecrets below is pure.
 */
export function resolveMockFallback(nodeEnv: string, raw: string | undefined): boolean {
  if (raw === undefined) return nodeEnv !== 'production';
  return raw !== 'false';
}

export const env = {
  ...parsed.data,
  MARKET_DATA_ALLOW_MOCK_FALLBACK: resolveMockFallback(
    parsed.data.NODE_ENV,
    parsed.data.MARKET_DATA_ALLOW_MOCK_FALLBACK,
  ),
};
export type Env = typeof env;

/**
 * Defense-in-depth for production boots: catches the classic "forgot to
 * change the example secret" mistake before it ships. Pure function so it's
 * unit-testable without a process.exit side effect - see findUnsafeProductionSecrets.test.ts.
 *
 * Secrets-manager-agnostic by design: Doppler, Vault Agent, and AWS Secrets
 * Manager (via ECS task definition `secrets`) all work by injecting real
 * values into `process.env` before the process starts, which this schema
 * already reads from directly. See README "Secrets management".
 */
export function findUnsafeProductionSecrets(
  config: Pick<
    Env,
    | 'JWT_ACCESS_SECRET'
    | 'JWT_REFRESH_SECRET'
    | 'COOKIE_SECRET'
    | 'SEED_ADMIN_PASSWORD'
    | 'RAZORPAY_KEY_SECRET'
    | 'RAZORPAY_WEBHOOK_SECRET'
    | 'MARKET_DATA_PROVIDER'
  >,
): string[] {
  const placeholderPatterns = ['change_me', 'changeme', 'dev_', 'example', 'xxxx'];
  const isPlaceholder = (value: string) => placeholderPatterns.some((p) => value.toLowerCase().includes(p));

  const problems: string[] = [];

  if (config.JWT_ACCESS_SECRET.length < 32 || isPlaceholder(config.JWT_ACCESS_SECRET)) {
    problems.push('JWT_ACCESS_SECRET must be a real, random 32+ character secret in production');
  }
  if (config.JWT_REFRESH_SECRET.length < 32 || isPlaceholder(config.JWT_REFRESH_SECRET)) {
    problems.push('JWT_REFRESH_SECRET must be a real, random 32+ character secret in production');
  }
  if (isPlaceholder(config.COOKIE_SECRET)) {
    problems.push('COOKIE_SECRET must not be the default placeholder value in production');
  }
  if (config.SEED_ADMIN_PASSWORD === 'ChangeMe123!') {
    problems.push('SEED_ADMIN_PASSWORD is still the default - change it before seeding production');
  }
  // A shared secret would let a 30-day refresh token verify as an access token.
  if (config.JWT_ACCESS_SECRET === config.JWT_REFRESH_SECRET) {
    problems.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values');
  }
  // HMAC accepts an empty key, so an unset secret makes signatures forgeable
  // by anyone rather than failing closed. See also assertSigningSecret in
  // payments.service.ts, which covers the legacy Stripe path at request time.
  if (!config.RAZORPAY_KEY_SECRET) {
    problems.push('RAZORPAY_KEY_SECRET must be set in production - payment signatures are forgeable without it');
  }
  if (!config.RAZORPAY_WEBHOOK_SECRET) {
    problems.push('RAZORPAY_WEBHOOK_SECRET must be set in production - payment webhooks are forgeable without it');
  }
  // Same reasoning as MARKET_DATA_ALLOW_MOCK_FALLBACK: invented prices do not
  // look like an outage, they look like trading.
  if (config.MARKET_DATA_PROVIDER === 'mock') {
    problems.push('MARKET_DATA_PROVIDER must be a real provider in production, not mock');
  }

  return problems;
}

if (env.NODE_ENV === 'production') {
  const problems = findUnsafeProductionSecrets(env);
  if (problems.length > 0) {
    console.error('Refusing to start in production with unsafe secrets:\n' + problems.map((p) => `  - ${p}`).join('\n'));
    process.exit(1);
  }
}
