import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import { seedAdmin } from './admin.seed';
import { seedPricing } from './pricing.seed';
import { seedSettings } from './settings.seed';
import { migrateLegacyFundedStatus } from './migrateLegacyFundedStatus';

async function run() {
  await connectDatabase();

  await seedAdmin();
  await seedPricing();
  await seedSettings();
  await migrateLegacyFundedStatus();

  logger.info('Seeding complete');
  await disconnectDatabase();
  process.exit(0);
}

run().catch((err) => {
  logger.error({ err }, 'Seeding failed');
  process.exit(1);
});
