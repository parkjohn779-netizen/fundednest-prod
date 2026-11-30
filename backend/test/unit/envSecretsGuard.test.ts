import { describe, expect, it } from 'vitest';
import { findUnsafeProductionSecrets } from '../../src/config/env';

const SAFE_CONFIG = {
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  COOKIE_SECRET: 'a-real-random-cookie-secret-value',
  SEED_ADMIN_PASSWORD: 'Xk9#mP2vLq8!wR',
  RAZORPAY_KEY_SECRET: 'a-real-razorpay-key-secret',
  RAZORPAY_WEBHOOK_SECRET: 'a-real-razorpay-webhook-secret',
  MARKET_DATA_PROVIDER: 'hybrid' as const,
};

describe('findUnsafeProductionSecrets', () => {
  it('reports nothing wrong for a fully real config', () => {
    expect(findUnsafeProductionSecrets(SAFE_CONFIG)).toHaveLength(0);
  });

  it('flags the example JWT access secret', () => {
    const problems = findUnsafeProductionSecrets({ ...SAFE_CONFIG, JWT_ACCESS_SECRET: 'change_me_access_secret_min_32_chars' });
    expect(problems.some((p) => p.includes('JWT_ACCESS_SECRET'))).toBe(true);
  });

  it('flags a JWT secret that is real-looking but too short', () => {
    const problems = findUnsafeProductionSecrets({ ...SAFE_CONFIG, JWT_REFRESH_SECRET: 'short' });
    expect(problems.some((p) => p.includes('JWT_REFRESH_SECRET'))).toBe(true);
  });

  it('flags the dev cookie secret', () => {
    const problems = findUnsafeProductionSecrets({ ...SAFE_CONFIG, COOKIE_SECRET: 'dev_cookie_secret' });
    expect(problems.some((p) => p.includes('COOKIE_SECRET'))).toBe(true);
  });

  it('flags the default seed admin password', () => {
    const problems = findUnsafeProductionSecrets({ ...SAFE_CONFIG, SEED_ADMIN_PASSWORD: 'ChangeMe123!' });
    expect(problems.some((p) => p.includes('SEED_ADMIN_PASSWORD'))).toBe(true);
  });

  it('flags identical JWT secrets', () => {
    const problems = findUnsafeProductionSecrets({ ...SAFE_CONFIG, JWT_REFRESH_SECRET: SAFE_CONFIG.JWT_ACCESS_SECRET });
    expect(problems.some((p) => p.includes('must be different'))).toBe(true);
  });

  it('flags empty Razorpay signing secrets, which would make signatures forgeable', () => {
    const problems = findUnsafeProductionSecrets({ ...SAFE_CONFIG, RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '' });
    expect(problems.some((p) => p.includes('RAZORPAY_KEY_SECRET'))).toBe(true);
    expect(problems.some((p) => p.includes('RAZORPAY_WEBHOOK_SECRET'))).toBe(true);
  });

  it('flags the mock market data provider', () => {
    const problems = findUnsafeProductionSecrets({ ...SAFE_CONFIG, MARKET_DATA_PROVIDER: 'mock' });
    expect(problems.some((p) => p.includes('MARKET_DATA_PROVIDER'))).toBe(true);
  });

  it('accumulates every problem at once rather than stopping at the first', () => {
    const problems = findUnsafeProductionSecrets({
      JWT_ACCESS_SECRET: 'change_me',
      JWT_REFRESH_SECRET: 'change_me_too',
      COOKIE_SECRET: 'dev_cookie_secret',
      SEED_ADMIN_PASSWORD: 'ChangeMe123!',
      RAZORPAY_KEY_SECRET: SAFE_CONFIG.RAZORPAY_KEY_SECRET,
      RAZORPAY_WEBHOOK_SECRET: SAFE_CONFIG.RAZORPAY_WEBHOOK_SECRET,
      MARKET_DATA_PROVIDER: SAFE_CONFIG.MARKET_DATA_PROVIDER,
    });
    expect(problems).toHaveLength(4);
  });
});
