import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/config/env', () => ({
  env: {
    CLIENT_URL: 'https://fundednest.in',
    ADMIN_URL: 'https://fundednest.in/admin',
    ADDITIONAL_ALLOWED_ORIGINS: ' https://fundednest.in , https://www.fundednest.in ,,',
  },
}));

describe('getAllowedOrigins', () => {
  it('always includes CLIENT_URL and ADMIN_URL', async () => {
    const { getAllowedOrigins } = await import('../../src/config/allowedOrigins');
    const origins = getAllowedOrigins();
    expect(origins).toContain('https://fundednest.in');
    expect(origins).toContain('https://fundednest.in/admin');
  });

  it('parses ADDITIONAL_ALLOWED_ORIGINS, trimming whitespace and dropping empty entries', async () => {
    const { getAllowedOrigins } = await import('../../src/config/allowedOrigins');
    const origins = getAllowedOrigins();
    expect(origins).toContain('https://fundednest.in');
    expect(origins).toContain('https://www.fundednest.in');
    expect(origins).toHaveLength(4);
  });
});
