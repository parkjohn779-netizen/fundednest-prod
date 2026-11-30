import { SystemSetting } from '../models/SystemSetting';
import { DEFAULT_ADDON_PRICES_USD } from '../modules/payments/addonPricing';
import { logger } from '../config/logger';

export async function seedSettings(): Promise<void> {
  const exists = await SystemSetting.findOne({ key: 'payments.addon_prices_usd' });
  if (!exists) {
    await SystemSetting.create({
      key: 'payments.addon_prices_usd',
      value: DEFAULT_ADDON_PRICES_USD,
      description: 'USD prices for account add-ons: reset, loss protection, fast track',
    });
  }

  logger.info('System settings seeded');
}
