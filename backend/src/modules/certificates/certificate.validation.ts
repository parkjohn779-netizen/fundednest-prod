import { z } from 'zod';

export const setPayoutCertificateListingSchema = z.object({
  body: z.object({
    publiclyListed: z.boolean(),
    // Only meaningful when publishing; the service enforces that it is
    // actually present in that case, so the two rules live in one place
    // rather than being half-stated here and half-stated there.
    consentReference: z.string().trim().min(3).max(300).optional(),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const issuePhaseClearanceSchema = z.object({
  body: z.object({
    phaseLabel: z.enum(['Phase 1 Clearance', 'Phase 2 Clearance']),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});
