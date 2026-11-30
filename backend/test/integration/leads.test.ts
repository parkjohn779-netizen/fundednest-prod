import { describe, expect, it, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { AdLead } from '../../src/models/AdLead';
import { Notification } from '../../src/models/Notification';
import { LeadsService } from '../../src/modules/leads/leads.service';
import { env } from '../../src/config/env';

describe('LeadsService.submitAdLead', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  const input = {
    name: 'Jane Trader',
    mobile: '+1 555 123 4567',
    email: 'jane@example.com',
    accountType: 'two_step' as const,
    accountSize: 50000,
    country: 'United States',
  };

  it('persists the lead and creates a dashboard admin notification', async () => {
    const saved = await LeadsService.submitAdLead(input);

    expect(saved.name).toBe(input.name);
    expect(saved.email).toBe(input.email);
    expect(saved.forwardedToSheet).toBe(false);

    const stored = await AdLead.findById(saved._id);
    expect(stored?.accountType).toBe('two_step');

    const notification = await Notification.findOne({ category: 'system', title: 'New ad lead' });
    expect(notification).not.toBeNull();
    expect(notification?.audience).toBe('admin');
    expect(notification?.message).toContain(input.email);
  });

  it('does nothing further when no Pabbly webhook URL is configured', async () => {
    const originalUrl = env.PABBLY_ADS_WEBHOOK_URL;
    const originalFetch = global.fetch;
    (env as { PABBLY_ADS_WEBHOOK_URL: string }).PABBLY_ADS_WEBHOOK_URL = '';
    global.fetch = vi.fn();

    const saved = await LeadsService.submitAdLead(input);
    expect(saved.forwardedToSheet).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();

    (env as { PABBLY_ADS_WEBHOOK_URL: string }).PABBLY_ADS_WEBHOOK_URL = originalUrl;
    global.fetch = originalFetch;
  });

  it('forwards to Pabbly and marks the lead as forwarded on success', async () => {
    const originalUrl = env.PABBLY_ADS_WEBHOOK_URL;
    const originalFetch = global.fetch;
    (env as { PABBLY_ADS_WEBHOOK_URL: string }).PABBLY_ADS_WEBHOOK_URL = 'https://connect.pabbly.com/workflow/sendwebhookdata/fake';
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchMock as unknown as typeof fetch;

    const saved = await LeadsService.submitAdLead(input);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(env.PABBLY_ADS_WEBHOOK_URL);

    const stored = await AdLead.findById(saved._id);
    expect(stored?.forwardedToSheet).toBe(true);

    (env as { PABBLY_ADS_WEBHOOK_URL: string }).PABBLY_ADS_WEBHOOK_URL = originalUrl;
    global.fetch = originalFetch;
  });

  it('still saves the lead and returns successfully when the Pabbly forward fails', async () => {
    const originalUrl = env.PABBLY_ADS_WEBHOOK_URL;
    const originalFetch = global.fetch;
    (env as { PABBLY_ADS_WEBHOOK_URL: string }).PABBLY_ADS_WEBHOOK_URL = 'https://connect.pabbly.com/workflow/sendwebhookdata/fake';
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 }) as unknown as typeof fetch;

    const saved = await LeadsService.submitAdLead(input);
    expect(saved._id).toBeDefined();

    const stored = await AdLead.findById(saved._id);
    expect(stored?.forwardedToSheet).toBe(false);

    (env as { PABBLY_ADS_WEBHOOK_URL: string }).PABBLY_ADS_WEBHOOK_URL = originalUrl;
    global.fetch = originalFetch;
  });
});
