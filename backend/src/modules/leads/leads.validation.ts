import { z } from 'zod';

export const submitAdLeadSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(200),
    mobile: z
      .string()
      .trim()
      .min(6, 'Enter a valid mobile number')
      .max(20)
      .regex(/^[0-9+\-\s()]+$/, 'Enter a valid mobile number'),
    email: z.string().trim().email().max(320),
    accountType: z.enum(['one_step', 'two_step', 'instant_funding']),
    accountSize: z.coerce.number().int().positive().max(10_000_000),
    country: z.string().trim().min(2).max(100),
    utmSource: z.string().trim().max(200).optional(),
    utmMedium: z.string().trim().max(200).optional(),
    utmCampaign: z.string().trim().max(200).optional(),
    fbclid: z.string().trim().max(500).optional(),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});
