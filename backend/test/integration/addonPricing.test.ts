import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { SystemSetting } from '../../src/models/SystemSetting';
import { getAddonPriceUsd, DEFAULT_ADDON_PRICES_USD } from '../../src/modules/payments/addonPricing';

beforeAll(async () => {
  await startTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

afterEach(async () => {
  await clearTestDb();
});

describe('getAddonPriceUsd', () => {
  it('uses the hardcoded default when no setting document exists at all', async () => {
    const price = await getAddonPriceUsd('reset_purchase');
    expect(price).toBe(DEFAULT_ADDON_PRICES_USD.reset_purchase);
  });

  it('uses the hardcoded default for a purpose missing from an otherwise-populated setting', async () => {
    await SystemSetting.create({ key: 'payments.addon_prices_usd', value: { loss_protection: 12 } });
    const price = await getAddonPriceUsd('reset_purchase');
    expect(price).toBe(DEFAULT_ADDON_PRICES_USD.reset_purchase);
  });

  it('does not brick every purpose when the stored value is an empty object - the exact production incident this guards against', async () => {
    // This is what an admin's Settings page PUT sends if it renders and
    // saves before the setting has ever been seeded (an empty `values`
    // state merged with an undefined `addonSetting.value`).
    await SystemSetting.create({ key: 'payments.addon_prices_usd', value: {} });

    await expect(getAddonPriceUsd('reset_purchase')).resolves.toBe(DEFAULT_ADDON_PRICES_USD.reset_purchase);
    await expect(getAddonPriceUsd('loss_protection')).resolves.toBe(DEFAULT_ADDON_PRICES_USD.loss_protection);
    await expect(getAddonPriceUsd('fast_track')).resolves.toBe(DEFAULT_ADDON_PRICES_USD.fast_track);
  });

  it('falls back to the default when a stored price is zero (a cleared form field saved as Number(""))', async () => {
    await SystemSetting.create({ key: 'payments.addon_prices_usd', value: { fast_track: 0 } });
    const price = await getAddonPriceUsd('fast_track');
    expect(price).toBe(DEFAULT_ADDON_PRICES_USD.fast_track);
  });

  it('uses the stored value when it is a valid positive number', async () => {
    await SystemSetting.create({ key: 'payments.addon_prices_usd', value: { reset_purchase: 25 } });
    const price = await getAddonPriceUsd('reset_purchase');
    expect(price).toBe(25);
  });
});
