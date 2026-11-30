import { SystemSetting } from '../../models/SystemSetting';
import { PaymentPurpose } from '../../models/Payment';
import { logger } from '../../config/logger';

const ADDON_SETTINGS_KEY = 'payments.addon_prices_usd';

// Flat USD prices for account add-ons, editable by admins via Settings
// (SystemSetting key `payments.addon_prices_usd`). These defaults seed the
// setting on first use.
export const DEFAULT_ADDON_PRICES_USD: Partial<Record<PaymentPurpose, number>> = {
  reset_purchase: 15,
  loss_protection: 10,
  fast_track: 20,
};

/**
 * Falls back to this specific purpose's default whenever the stored value
 * doesn't have a usable price for it - not just when the setting document
 * is entirely absent. Previously `setting?.value ?? DEFAULT_ADDON_PRICES_USD`
 * only used the defaults when `value` itself was nullish, so a stored
 * value of `{}` (e.g. the admin Settings page saving an empty form before
 * the setting had ever been seeded) permanently bricked every add-on
 * checkout with a 500, with no way back to a working state short of
 * direct DB surgery. A per-key fallback means a missing/cleared/invalid
 * price for *one* purpose only ever affects that one purpose, and never an
 * outright outage.
 */
export async function getAddonPriceUsd(purpose: PaymentPurpose): Promise<number> {
  const setting = await SystemSetting.findOne({ key: ADDON_SETTINGS_KEY }).lean();
  const stored = (setting?.value as Partial<Record<PaymentPurpose, number>> | undefined)?.[purpose];

  if (typeof stored === 'number' && stored > 0) return stored;

  const fallback = DEFAULT_ADDON_PRICES_USD[purpose];
  if (!fallback) throw new Error(`No add-on price configured for purpose "${purpose}"`);

  if (setting) {
    // The setting document exists (an admin has saved this page before) but
    // this specific purpose's price is missing/zero/invalid - worth a log
    // line so it's discoverable, unlike a brand-new install where no
    // setting exists yet at all and using the default is entirely expected.
    logger.warn({ purpose, storedValue: stored }, 'Add-on price setting has no valid value for this purpose - using the hardcoded default');
  }

  return fallback;
}
