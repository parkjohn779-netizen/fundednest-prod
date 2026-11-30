import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import { env } from '../config/env';
import { User } from '../models/User';
import { TradingAccount } from '../models/TradingAccount';
import { buildRuleSet } from '../modules/challenges/ruleSets';
import { generateAccountNumber, generateTradingLogin } from '../common/utils/generators';

const COUNT = Number(process.env.LOAD_TEST_ACCOUNT_COUNT ?? 50);
const PASSWORD = 'LoadTest123!';
const OUTPUT_PATH = path.resolve(__dirname, '../../../load-tests/accounts.json');

/**
 * Creates N active, funded trading accounts with known credentials for load
 * testing the trading endpoints. Never run against a production database -
 * this exists purely to give k6 VUs something real to log in as, since the
 * public API deliberately has no "give me a free funded account" endpoint.
 */
async function run() {
  if (env.NODE_ENV === 'production') {
    logger.error('Refusing to seed load-test accounts in production');
    process.exit(1);
  }

  await connectDatabase();

  const passwordHash = await bcrypt.hash(PASSWORD, env.BCRYPT_SALT_ROUNDS);
  const accounts: { email: string; password: string; accountId: string }[] = [];

  for (let i = 0; i < COUNT; i++) {
    const email = `loadtest.trader.${i}@fundednest.internal`;

    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({ fullName: `Load Test Trader ${i}`, email, passwordHash, role: 'trader', isEmailVerified: true });
    }

    let account = await TradingAccount.findOne({ userId: user._id });
    if (!account) {
      account = await TradingAccount.create({
        userId: user._id,
        accountNumber: generateAccountNumber(),
        tradingLogin: generateTradingLogin(),
        tradingPasswordHash: passwordHash,
        accountKind: 'live',
        challengeType: 'two_step',
        ruleSetKey: 'standard',
        ruleSet: buildRuleSet('standard', 'two_step'),
        accountSize: 10000,
        initialBalance: 10000,
        balance: 10000,
        equity: 10000,
        highestEquity: 10000,
        dayStartEquity: 10000,
        dayStartDate: new Date().toISOString().slice(0, 10),
        phaseStartBalance: 10000,
        phase: 'funded',
        status: 'active',
        payoutEligible: true,
        profitSplit: 80,
      });
    }

    accounts.push({ email, password: PASSWORD, accountId: String(account._id) });
  }

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(accounts, null, 2));
  logger.info({ count: accounts.length, outputPath: OUTPUT_PATH }, 'Load-test accounts seeded');

  await disconnectDatabase();
  process.exit(0);
}

run().catch((err) => {
  logger.error({ err }, 'Load-test account seeding failed');
  process.exit(1);
});
