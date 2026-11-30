import { z } from 'zod';

export const submitContactMessageSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(200),
    email: z.string().trim().email().max(320),
    subject: z.string().trim().min(1).max(200),
    message: z.string().trim().min(1).max(5000),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});
