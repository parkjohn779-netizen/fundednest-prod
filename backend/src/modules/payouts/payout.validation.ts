import { z } from 'zod';

export const requestPayoutSchema = z.object({
  body: z.object({
    tradingAccountId: z.string().min(1),
    requestedAmount: z.number().positive().finite().max(1_000_000),
    payoutMethod: z.enum(['bank_transfer', 'crypto_wallet']),
    payoutDestination: z.string().min(4, 'Provide your bank account details or wallet address').max(500),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const recordHistoricalPayoutSchema = z.object({
  body: z.object({
    tradingAccountId: z.string().min(1),
    requestedAmount: z.number().positive().finite().max(1_000_000),
    // The date the money actually left, not the date it is being recorded.
    paidAt: z.string().min(4),
    payoutMethod: z.enum(['bank_transfer', 'crypto_wallet']),
    // Mandatory, unlike the platform flow: this is what makes a backfilled
    // row evidence of a transfer that happened rather than an assertion.
    paymentReference: z.string().trim().min(4, 'Provide the bank UTR, UPI reference, or crypto transaction id').max(200),
    profitSplitPercent: z.number().min(0).max(100).optional(),
    notes: z.string().max(1000).optional(),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const markPaidSchema = z.object({
  body: z.object({
    paymentReference: z.string().trim().min(4, 'Provide the bank UTR, UPI reference, or crypto transaction id').max(200),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const reviewPayoutSchema = z.object({
  body: z.object({
    decision: z.enum(['approved', 'rejected']),
    notes: z.string().max(1000).optional(),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});
