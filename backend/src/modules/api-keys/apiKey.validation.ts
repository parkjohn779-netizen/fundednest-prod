import { z } from 'zod';

export const createApiKeySchema = z.object({
  body: z.object({ label: z.string().min(1).max(60) }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const setWebhookSchema = z.object({
  body: z.object({ webhookUrl: z.string().url().max(500).nullable() }),
  query: z.object({}).optional(),
  params: z.object({ id: z.string().min(1) }),
});
