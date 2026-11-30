import { z } from 'zod';

const challengeTypeEnum = z.enum(['one_step', 'two_step', 'instant_funding']);

export const createChallengePlanSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(100),
    challengeType: challengeTypeEnum,
    accountSize: z.number().positive().finite().max(5_000_000),
    priceUsd: z.number().positive().finite().max(100_000),
    currency: z.enum(['INR', 'USD']).default('USD'),
    ruleSetKey: z.enum(['standard', 'aggressive', 'vip', 'custom']).default('standard'),
    profitTargetPhase1: z.number().min(0).max(100),
    profitTargetPhase2: z.number().min(0).max(100).optional(),
    dailyLossPercent: z.number().min(0).max(100).default(3),
    totalLossPercent: z.number().min(0).max(100).default(6),
    minTradingDays: z.number().int().min(0).max(365).default(5),
    // 100 = no consistency rule (see ruleSets.ts's NO_CONSISTENCY_RULE) -
    // this is the default for the common case (an evaluation plan); admins
    // creating an instant_funding/live plan should set a real value.
    consistencyRulePercent: z.number().min(0).max(100).default(100),
    leverage: z.number().int().positive().max(2000).default(100),
    profitSplit: z.number().min(0).max(100).default(80),
    maxPositions: z.number().int().positive().max(1000).default(10),
    maxLotSize: z.number().positive().finite().max(10_000).default(4),
    scalingEnabled: z.boolean().default(true),
    sortOrder: z.number().finite().default(0),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const updateChallengePlanSchema = z.object({
  body: createChallengePlanSchema.shape.body.partial(),
  query: z.object({}).optional(),
  params: z.object({ id: z.string().min(1) }),
});

export const setActiveSchema = z.object({
  body: z.object({ isActive: z.boolean() }),
  query: z.object({}).optional(),
  params: z.object({ id: z.string().min(1) }),
});

export type CreateChallengePlanInput = z.infer<typeof createChallengePlanSchema>['body'];
export type UpdateChallengePlanInput = z.infer<typeof updateChallengePlanSchema>['body'];
