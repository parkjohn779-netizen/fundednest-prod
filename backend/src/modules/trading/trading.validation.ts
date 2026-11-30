import { z } from 'zod';

// Sanity ceilings, not business rules: the real limits (ruleSet.maxLotSize,
// SL/TP direction vs. price) are enforced in the service layer - these just
// stop absurd values (1e12 lots, a price beyond any real instrument) from
// ever reaching the math below, where extreme magnitudes can produce
// Infinity/precision artifacts instead of a clean validation error.
const LOT_SIZE_CEILING = 1_000;
const PRICE_CEILING = 10_000_000;
const TRAILING_PIPS_CEILING = 100_000;

export const placeOrderSchema = z.object({
  body: z.object({
    tradingAccountId: z.string().min(1),
    symbol: z.string().min(3).max(20),
    side: z.enum(['buy', 'sell']),
    orderType: z.enum(['market', 'limit', 'stop']),
    lotSize: z.number().positive().max(LOT_SIZE_CEILING),
    requestedPrice: z.number().positive().max(PRICE_CEILING).optional(),
    stopLoss: z.number().positive().max(PRICE_CEILING).optional(),
    takeProfit: z.number().positive().max(PRICE_CEILING).optional(),
    trailingStopPips: z.number().positive().max(TRAILING_PIPS_CEILING).optional(),
    // Client-generated per-attempt key so a double-click or a network-level
    // retry of the exact same submit is a no-op instead of a second order.
    clientOrderId: z.string().min(1).max(100).optional(),
    // Optional "Good Till" expiry for a pending limit/stop order - GTC
    // (never expires) unless the trader sets one.
    expiresAt: z.string().datetime().optional(),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const closePositionSchema = z.object({
  // `lotSize` <= the position's remaining size closes only that portion
  // (a partial close); omitted or >= the full remaining size closes it all.
  body: z.object({ lotSize: z.number().positive().max(LOT_SIZE_CEILING).optional() }).optional(),
  query: z.object({}).optional(),
  params: z.object({ positionId: z.string().min(1) }),
});

export const modifyPositionSchema = z.object({
  body: z.object({
    stopLoss: z.number().positive().max(PRICE_CEILING).nullable().optional(),
    takeProfit: z.number().positive().max(PRICE_CEILING).nullable().optional(),
    trailingStopPips: z.number().positive().max(TRAILING_PIPS_CEILING).nullable().optional(),
    // Pending orders only (service-enforced): moves the order's trigger
    // price. Not nullable - a pending order without a trigger price is
    // meaningless, so "clearing" it is never a valid request.
    requestedPrice: z.number().positive().max(PRICE_CEILING).optional(),
  }),
  query: z.object({}).optional(),
  params: z.object({ positionId: z.string().min(1) }),
});
