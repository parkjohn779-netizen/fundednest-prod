import { z } from 'zod';
import { objectIdParam } from '../../common/validation/objectId';

export const markReferralPaidSchema = z.object({
  body: z.object({}).optional(),
  query: z.object({}).optional(),
  params: z.object({ id: objectIdParam }),
});
