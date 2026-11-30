import { z } from 'zod';

const accountKindEnum = z.enum(['one_step', 'two_step', 'instant_funding', 'demo', 'live', 'sponsored']);
const ruleSetKeyEnum = z.enum(['standard', 'aggressive', 'vip', 'custom']);
// Standard tiers top out at $200K - a custom size is a deliberate admin
// escape hatch for one-off arrangements, not an unbounded number. Without
// `.finite()` here, `z.number().positive()` alone accepts `Infinity`
// (`typeof Infinity === 'number'` and it's not NaN), which would otherwise
// sail through as a fabricated balance disconnected from any real pricing
// tier and start driving payout-eligibility math downstream.
const accountSizeEnum = z.union([
  z.literal(5000),
  z.literal(10000),
  z.literal(25000),
  z.literal(50000),
  z.literal(100000),
  z.literal(200000),
  z.number().positive().finite().max(5_000_000), // custom size
]);

export const adminProvisionAccountSchema = z.object({
  body: z.object({
    fullName: z.string().min(2).max(100),
    email: z.string().email().max(254),
    mobile: z.string().max(20).optional(),
    country: z.string().max(56).optional(),
    address: z.string().max(200).optional(),
    city: z.string().max(100).optional(),
    state: z.string().max(100).optional(),
    postalCode: z.string().max(20).optional(),

    accountKind: accountKindEnum,
    accountSize: accountSizeEnum,
    ruleSetKey: ruleSetKeyEnum.default('standard'),

    initialBalance: z.number().positive().finite().max(5_000_000).optional(),
    leverage: z.number().int().positive().default(100),
    profitSplit: z.number().min(0).max(100).default(80),

    profitTargetPhase1: z.number().min(0).max(100).optional(),
    profitTargetPhase2: z.number().min(0).max(100).optional(),
    dailyLossPercent: z.number().min(0).max(100).optional(),
    totalLossPercent: z.number().min(0).max(100).optional(),
    minTradingDays: z.number().int().min(0).optional(),
    consistencyRulePercent: z.number().min(0).max(100).optional(),
    newsTradingAllowed: z.boolean().optional(),
    weekendHoldingAllowed: z.boolean().optional(),
    maxPositions: z.number().int().positive().optional(),
    maxLotSize: z.number().positive().optional(),
    // 0 disables the holding rule for this account (stored as-is; the exit
    // policy treats 0/absent as exempt) - capped at an hour as a sanity
    // ceiling against typos, not a business rule.
    minimumHoldingSeconds: z.number().int().min(0).max(3600).optional(),
    drawdownMode: z.enum(['static', 'trailing']).optional(),
    // Keys validated as known symbols at the service layer isn't necessary:
    // an unknown-symbol cap simply never matches an order, harmless.
    symbolMaxLots: z.record(z.string().min(3).max(20), z.number().positive()).optional(),
    maxAggregateLots: z.number().positive().optional(),
    hedgingAllowed: z.boolean().optional(),

    scalingEnabled: z.boolean().default(true),
    resetAllowed: z.boolean().default(true),
    lossProtection: z.boolean().default(false),
    fastTrack: z.boolean().default(false),

    isGift: z.boolean().default(false),
    adminNotes: z.string().max(2000).optional(),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const bulkCsvSchema = z.object({
  body: z.object({
    rows: z.array(adminProvisionAccountSchema.shape.body).min(1).max(500),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const cloneAccountSchema = z.object({
  body: z.object({ sourceAccountId: z.string().min(1), email: z.string().email().max(254).optional() }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const upgradeDowngradeSchema = z.object({
  body: z.object({ newAccountSize: accountSizeEnum, newChallengePlanId: z.string().optional() }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const suspendSchema = z.object({
  body: z.object({ reason: z.string().min(1).max(1000) }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

// Restoring an account deliberately doesn't collect a reason in the admin
// UI (only suspend/freeze do, via confirmAction's requireReason flag) - it
// was reusing suspendSchema, whose reason is required, so every restore
// request failed validation before it ever reached the controller.
export const restoreSchema = z.object({
  body: z.object({ reason: z.string().max(1000).optional() }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const loginAsTraderSchema = z.object({
  body: z.object({ reason: z.string().min(1).max(1000) }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

/**
 * Per-field bounds for post-provision rule edits. Every editable field is
 * listed explicitly - an allowlist, not a passthrough, so a typo'd or
 * hostile key can never reach the account document. Bounds are sanity
 * ceilings against fat-fingers (a 900% daily loss, a 10,000x leverage),
 * not business policy: policy lives in the product templates.
 */
export const EDITABLE_RULE_FIELDS = {
  profitTargetPhase1: z.number().min(0).max(100),
  profitTargetPhase2: z.number().min(0).max(100),
  dailyLossPercent: z.number().min(0.1).max(100),
  totalLossPercent: z.number().min(0.1).max(100),
  drawdownMode: z.enum(['static', 'trailing']),
  minTradingDays: z.number().int().min(0).max(365),
  consistencyRulePercent: z.number().min(0).max(100),
  maxPositions: z.number().int().min(1).max(500),
  maxLotSize: z.number().positive().max(1000),
  maxAggregateLots: z.number().positive().max(10_000),
  symbolMaxLots: z.record(z.string().min(3).max(20), z.number().positive().max(1000)),
  minimumHoldingSeconds: z.number().int().min(0).max(3600),
  hedgingAllowed: z.boolean(),
  newsTradingAllowed: z.boolean(),
  newsBufferMinutes: z.number().int().min(0).max(240),
  weekendHoldingAllowed: z.boolean(),
  lotSizeConsistency: z.boolean(),
} as const;

/** Account-level (not rule-set) fields editable through the same audited path. */
export const EDITABLE_ACCOUNT_FIELDS = {
  leverage: z.number().int().min(1).max(1000),
  profitSplit: z.number().min(0).max(100),
} as const;

export const updateAccountRulesSchema = z.object({
  body: z.object({
    // Partial by design: the editor sends only what changed, so an
    // untouched field can never be accidentally rewritten to a default.
    changes: z
      .object({
        ...EDITABLE_RULE_FIELDS,
        ...EDITABLE_ACCOUNT_FIELDS,
      })
      .partial()
      .refine((c) => Object.keys(c).length > 0, 'At least one change is required'),
    reason: z.string().min(5).max(1000),
  }),
  query: z.object({}).optional(),
  params: z.object({ id: z.string().min(1) }),
});

export const adjustBalanceSchema = z.object({
  body: z.object({
    // Signed: positive credits, negative debits. Zero is meaningless and
    // rejected; the magnitude cap is a fat-finger guard, not a business
    // rule - genuinely larger corrections should be done as two documented
    // adjustments so each carries its own reason.
    amount: z
      .number()
      .finite()
      .refine((v) => v !== 0, 'Adjustment amount cannot be zero')
      .refine((v) => Math.abs(v) <= 1_000_000, 'Adjustment magnitude is capped at 1,000,000'),
    reason: z.string().min(5).max(1000),
  }),
  query: z.object({}).optional(),
  params: z.object({ id: z.string().min(1) }),
});

export type AdminProvisionAccountInput = z.infer<typeof adminProvisionAccountSchema>['body'];
