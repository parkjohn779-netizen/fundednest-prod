import { describe, expect, it } from 'vitest';
import { assertSafeWebhookUrl } from '../../src/common/utils/webhookUrl.util';

describe('assertSafeWebhookUrl', () => {
  it('rejects non-http(s) schemes', async () => {
    await expect(assertSafeWebhookUrl('ftp://example.com/hook')).rejects.toThrow();
    await expect(assertSafeWebhookUrl('file:///etc/passwd')).rejects.toThrow();
  });

  it('rejects loopback and localhost', async () => {
    await expect(assertSafeWebhookUrl('http://localhost:3000/hook')).rejects.toThrow();
    await expect(assertSafeWebhookUrl('http://127.0.0.1/hook')).rejects.toThrow();
  });

  it('rejects private IPv4 ranges', async () => {
    await expect(assertSafeWebhookUrl('http://10.0.0.5/hook')).rejects.toThrow();
    await expect(assertSafeWebhookUrl('http://192.168.1.1/hook')).rejects.toThrow();
    await expect(assertSafeWebhookUrl('http://172.16.0.1/hook')).rejects.toThrow();
  });

  it('rejects the cloud metadata address', async () => {
    await expect(assertSafeWebhookUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow();
  });

  it('rejects malformed URLs', async () => {
    await expect(assertSafeWebhookUrl('not a url')).rejects.toThrow();
  });

  it('accepts a well-formed public https URL', async () => {
    // An IP literal (not a hostname) so this never performs a real DNS
    // lookup - net.isIP short-circuits straight to the range check, keeping
    // this test offline like the rest of the suite.
    await expect(assertSafeWebhookUrl('https://8.8.8.8/webhooks/fundednest')).resolves.toBeUndefined();
  });
});
