import { cpus } from 'os';
import { defineConfig } from 'vitest/config';

/**
 * Concurrent test files, capped.
 *
 * Secondary to the real fix (one shared in-memory MongoDB - see
 * test/globalSetup.ts), but kept: 43 integration files connecting and
 * dropping databases at once still generates enough contention to be worth
 * bounding, and an unbounded pool on a 64-core CI runner would spawn 63
 * workers for a suite that finishes in half a minute on eight.
 *
 * The symptom this chain of changes fixes: a file reported as FAILED with
 * its tests skipped, a red suite with zero failing assertions, which is the
 * most misleading way a test run can break. Seen on accountRuleEditor and
 * referralRaces, both passing in isolation.
 */
const MAX_TEST_WORKERS = Math.max(2, Math.min(8, cpus().length - 1));

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['test/**/*.test.ts'],
    globalSetup: ['./test/globalSetup.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    // Both bounds, deliberately. The pool derives its `min` from the core
    // count, so lowering only the `max` throws "minThreads and maxThreads
    // must not conflict" before a single test runs - including via the
    // `maxWorkers` shorthand, which sets the max without touching the min.
    minWorkers: 1,
    maxWorkers: MAX_TEST_WORKERS,
    env: {
      NODE_ENV: 'test',
      MONGO_URI: 'mongodb://localhost:27017/fundednest_test',
      JWT_ACCESS_SECRET: 'test_access_secret_min_32_characters_long',
      JWT_REFRESH_SECRET: 'test_refresh_secret_min_32_characters_long',
      // twelveDataProvider.test.ts needs this set so `start()` doesn't throw
      // before its WebSocket-behavior tests get a chance to run.
      TWELVE_DATA_API_KEY: 'test_twelve_data_api_key',
      RAZORPAY_KEY_ID: 'rzp_test_key_id',
      RAZORPAY_KEY_SECRET: 'test_razorpay_key_secret',
      RAZORPAY_WEBHOOK_SECRET: 'test_razorpay_webhook_secret',
    },
  },
});
