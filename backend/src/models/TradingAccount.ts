import { Schema, model, Document, Types } from 'mongoose';
import { ChallengeType } from './ChallengePlan';

export type AccountKind = 'one_step' | 'two_step' | 'instant_funding' | 'demo' | 'live' | 'sponsored';
export type AccountPhase = 'phase_1' | 'phase_2' | 'funded';
export type AccountStatus = 'pending' | 'active' | 'breached' | 'passed' | 'funded' | 'suspended' | 'frozen' | 'closed';
export type RuleSetKey = 'standard' | 'aggressive' | 'vip' | 'custom';

export interface IRuleSet {
  profitTargetPhase1: number;
  profitTargetPhase2?: number;
  dailyLossPercent: number;
  totalLossPercent: number;
  minTradingDays: number;
  consistencyRulePercent: number;
  newsTradingAllowed: boolean;
  newsBufferMinutes: number;
  weekendHoldingAllowed: boolean;
  maxPositions: number;
  maxLotSize: number;
  lotSizeConsistency: boolean;
  /** Minimum seconds a position must stay open before the TRADER may close it manually (system exits - SL/TP/liquidation/breach/admin - are always exempt). Absent on accounts provisioned before the rule existed: their purchased terms are never retroactively tightened. */
  minimumHoldingSeconds?: number;
  /** How the total-loss floor is anchored: 'static' (fixed below initial balance - the default and the only published mode) or 'trailing' (ratchets below the persisted equity high-water mark). Absent = static. */
  drawdownMode?: 'static' | 'trailing';
  /** Per-symbol cap on AGGREGATE open+pending lots (e.g. { XAUUSD: 2 }) - both a per-order ceiling and a sum across simultaneous positions, so five 1-lot orders can't sidestep a 2-lot symbol cap. Symbols not listed fall back to maxLotSize per order with no aggregate symbol cap. */
  symbolMaxLots?: Record<string, number>;
  /** Cap on total open+pending lots across ALL symbols. Absent = no aggregate cap (margin remains the binding constraint). */
  maxAggregateLots?: number;
  /** false = same-symbol opposite-direction positions are rejected (HEDGING_NOT_ALLOWED). Absent = allowed - accounts provisioned before this rule keep the terms they purchased. */
  hedgingAllowed?: boolean;
  /** Smallest payout that can be requested. Absent = no minimum: payout rules added after purchase never apply to older accounts. */
  payoutMinAmount?: number;
  /** Days that must pass after a paid payout before the next request. Absent = no wait. */
  payoutIntervalDays?: number;
  /** No single profitable day may exceed this share of the profit being paid out. Absent = no payout consistency check. */
  payoutConsistencyPercent?: number;
}

export interface ITradingAccount extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  accountNumber: string;
  tradingLogin: string;
  tradingPasswordHash: string;
  accountKind: AccountKind;
  challengeType: ChallengeType;
  challengePlanId?: Types.ObjectId;
  ruleSetKey: RuleSetKey;
  ruleSet: IRuleSet;
  accountSize: number;
  initialBalance: number;
  balance: number;
  equity: number;
  leverage: number;
  profitSplit: number;
  phase: AccountPhase;
  status: AccountStatus;
  highestEquity: number;
  dayStartEquity: number;
  dayStartDate: string;
  phaseStartBalance: number;
  phaseStartedAt: Date;
  tradingDaysCount: number;
  scalingEnabled: boolean;
  scalingLevel: number;
  /** Start of the current monthly scaling evaluation window, and the realized balance at that moment - both reset every cycle regardless of outcome. */
  scalingCycleStartAt?: Date;
  scalingCycleStartBalance?: number;
  resetAllowed: boolean;
  resetsUsed: number;
  lossProtection: boolean;
  /** Set when Loss Protection has saved this account from a breach. It works once. */
  lossProtectionUsedAt?: Date;
  fastTrack: boolean;
  payoutEligible: boolean;
  lastPayoutAt?: Date;
  breachedAt?: Date;
  breachReason?: string;
  passedAt?: Date;
  fundedAt?: Date;
  isGift: boolean;
  clonedFromAccountId?: Types.ObjectId;
  /** First account in this challenge lineage (the originally purchased account). Absent on accounts that predate the fresh-account-per-phase lifecycle or that are themselves the origin. */
  /** False when the stored equity rests on a price known to be missing or stale. Absent means true. The rule engine won't breach on it - see recomputeEquity. */
  equityFullyPriced?: boolean;
  originAccountId?: Types.ObjectId;
  /** The Payment that provisioned this account. Unique, so a provisioning retry can never create a second account for one payment. */
  sourcePaymentId?: Types.ObjectId;
  /** Immediate predecessor account this one was provisioned from on a phase pass. */
  previousAccountId?: Types.ObjectId;
  /** Successor account provisioned when this account passed its phase - doubles as the idempotency marker: at most one successor can ever exist. */
  successorAccountId?: Types.ObjectId;
  adminNotes?: string;
  fraudFlagged: boolean;
  createdByAdminId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const ruleSetSchema = new Schema<IRuleSet>(
  {
    profitTargetPhase1: { type: Number, required: true },
    profitTargetPhase2: { type: Number },
    dailyLossPercent: { type: Number, required: true },
    totalLossPercent: { type: Number, required: true },
    minTradingDays: { type: Number, required: true },
    consistencyRulePercent: { type: Number, required: true },
    newsTradingAllowed: { type: Boolean, default: false },
    newsBufferMinutes: { type: Number, default: 2 },
    weekendHoldingAllowed: { type: Boolean, default: false },
    maxPositions: { type: Number, default: 10 },
    maxLotSize: { type: Number, default: 5 },
    lotSizeConsistency: { type: Boolean, default: true },
    // Deliberately NO default: a default would make legacy accounts (whose
    // snapshots lack the field) pick up the restriction on their next
    // .save(), silently tightening terms they purchased under.
    minimumHoldingSeconds: { type: Number },
    // Same no-default reasoning as minimumHoldingSeconds for all three:
    // absent means the historical behavior (static floor, per-order lot cap
    // only), and only explicitly-configured rule sets get the new limits.
    drawdownMode: { type: String, enum: ['static', 'trailing'] },
    symbolMaxLots: { type: Map, of: Number },
    maxAggregateLots: { type: Number },
    hedgingAllowed: { type: Boolean },
    payoutMinAmount: { type: Number },
    payoutIntervalDays: { type: Number },
    payoutConsistencyPercent: { type: Number },
  },
  { _id: false },
);

const tradingAccountSchema = new Schema<ITradingAccount>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    accountNumber: { type: String, required: true, unique: true },
    tradingLogin: { type: String, required: true, unique: true },
    tradingPasswordHash: { type: String, required: true, select: false },
    accountKind: { type: String, enum: ['one_step', 'two_step', 'instant_funding', 'demo', 'live', 'sponsored'], required: true },
    challengeType: { type: String, enum: ['one_step', 'two_step', 'instant_funding'], required: true },
    challengePlanId: { type: Schema.Types.ObjectId, ref: 'ChallengePlan' },
    ruleSetKey: { type: String, enum: ['standard', 'aggressive', 'vip', 'custom'], default: 'standard' },
    ruleSet: { type: ruleSetSchema, required: true },
    accountSize: { type: Number, required: true },
    initialBalance: { type: Number, required: true },
    balance: { type: Number, required: true },
    equity: { type: Number, required: true },
    leverage: { type: Number, default: 100 },
    profitSplit: { type: Number, default: 80 },
    phase: { type: String, enum: ['phase_1', 'phase_2', 'funded'], default: 'phase_1' },
    status: {
      type: String,
      enum: ['pending', 'active', 'breached', 'passed', 'funded', 'suspended', 'frozen', 'closed'],
      default: 'active',
      index: true,
    },
    highestEquity: { type: Number, required: true },
    dayStartEquity: { type: Number, required: true },
    dayStartDate: { type: String, required: true },
    phaseStartBalance: { type: Number, required: true },
    phaseStartedAt: { type: Date, default: () => new Date() },
    tradingDaysCount: { type: Number, default: 0 },
    scalingEnabled: { type: Boolean, default: true },
    scalingLevel: { type: Number, default: 0 },
    scalingCycleStartAt: { type: Date },
    scalingCycleStartBalance: { type: Number },
    resetAllowed: { type: Boolean, default: true },
    resetsUsed: { type: Number, default: 0 },
    lossProtection: { type: Boolean, default: false },
    lossProtectionUsedAt: { type: Date },
    fastTrack: { type: Boolean, default: false },
    payoutEligible: { type: Boolean, default: false },
    lastPayoutAt: { type: Date },
    breachedAt: { type: Date },
    breachReason: { type: String },
    passedAt: { type: Date },
    fundedAt: { type: Date },
    isGift: { type: Boolean, default: false },
    clonedFromAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount' },
    equityFullyPriced: { type: Boolean },
    originAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount', index: true },
    sourcePaymentId: { type: Schema.Types.ObjectId, ref: 'Payment' },
    previousAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount' },
    successorAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount' },
    adminNotes: { type: String },
    fraudFlagged: { type: Boolean, default: false },
    createdByAdminId: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

tradingAccountSchema.index({ userId: 1, status: 1 });
tradingAccountSchema.index({ createdAt: -1 });
tradingAccountSchema.index({ sourcePaymentId: 1 }, { unique: true, partialFilterExpression: { sourcePaymentId: { $exists: true } } });

export const TradingAccount = model<ITradingAccount>('TradingAccount', tradingAccountSchema);
