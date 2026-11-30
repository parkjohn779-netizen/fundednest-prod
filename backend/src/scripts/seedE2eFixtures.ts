import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import { env } from '../config/env';
import { Coupon } from '../models/Coupon';
import { User } from '../models/User';
import { TradingAccount } from '../models/TradingAccount';
import { buildRuleSet } from '../modules/challenges/ruleSets';
import { generateTradingLogin } from '../common/utils/generators';

const FIXTURE_EMAIL = 'priya.trader@example.com';
const FIXTURE_PASSWORD = 'TestPass123!';

/**
 * Creates the funded-account fixture trader the E2E suite (frontend/e2e)
 * logs in as. Idempotent - safe to run against an already-seeded database.
 * Never run in production (same guard as seedLoadTestAccounts.ts).
 */
async function run() {
  if (env.NODE_ENV === 'production') {
    logger.error('Refusing to seed E2E fixtures in production');
    process.exit(1);
  }

  await connectDatabase();

  const passwordHash = await bcrypt.hash(FIXTURE_PASSWORD, env.BCRYPT_SALT_ROUNDS);

  let user = await User.findOne({ email: FIXTURE_EMAIL });
  if (!user) {
    user = await User.create({ fullName: 'Priya Trader', email: FIXTURE_EMAIL, passwordHash, role: 'trader', isEmailVerified: true });
    logger.info({ email: FIXTURE_EMAIL }, 'E2E fixture trader created');
  } else {
    logger.info({ email: FIXTURE_EMAIL }, 'E2E fixture trader already exists, skipping');
  }

  await Coupon.updateOne(
    { code: 'LAUNCH20' },
    { $setOnInsert: { code: 'LAUNCH20', discountType: 'percent', discountValue: 20 } },
    { upsert: true },
  );

  const existingAccount = await TradingAccount.findOne({ userId: user._id });
  if (!existingAccount) {
    await TradingAccount.create({
      userId: user._id,
      accountNumber: 'FN-TEST0001',
      tradingLogin: generateTradingLogin(),
      tradingPasswordHash: passwordHash,
      accountKind: 'live',
      challengeType: 'two_step',
      ruleSetKey: 'standard',
      ruleSet: buildRuleSet('standard', 'two_step'),
      accountSize: 10000,
      initialBalance: 10000,
      balance: 10550,
      equity: 10550,
      highestEquity: 10550,
      dayStartEquity: 10550,
      dayStartDate: new Date().toISOString().slice(0, 10),
      phaseStartBalance: 10000,
      phase: 'funded',
      status: 'active',
      payoutEligible: true,
      profitSplit: 80,
    });
    logger.info({ accountNumber: 'FN-TEST0001' }, 'E2E fixture funded account created');
  } else {
    logger.info('E2E fixture account already exists, skipping');
  }

  await disconnectDatabase();
  process.exit(0);
}

run().catch((err) => {
  logger.error({ err }, 'E2E fixture seeding failed');
  process.exit(1);
});
