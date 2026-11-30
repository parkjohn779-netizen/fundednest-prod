import { Schema, model, Document, Types } from 'mongoose';

export type ChallengeType = 'one_step' | 'two_step' | 'instant_funding';
export type AccountSize = 5000 | 10000 | 25000 | 50000 | 100000 | 200000;

export interface IChallengePlan extends Document {
  _id: Types.ObjectId;
  name: string;
  challengeType: ChallengeType;
  accountSize: AccountSize;
  priceUsd: number;
  currency: 'INR' | 'USD';
  ruleSetKey: 'standard' | 'aggressive' | 'vip' | 'custom';
  profitTargetPhase1: number;
  profitTargetPhase2?: number;
  dailyLossPercent: number;
  totalLossPercent: number;
  minTradingDays: number;
  consistencyRulePercent: number;
  leverage: number;
  profitSplit: number;
  maxPositions: number;
  maxLotSize: number;
  scalingEnabled: boolean;
  isActive: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

const challengePlanSchema = new Schema<IChallengePlan>(
  {
    name: { type: String, required: true },
    challengeType: { type: String, enum: ['one_step', 'two_step', 'instant_funding'], required: true },
    accountSize: { type: Number, required: true },
    priceUsd: { type: Number, required: true },
    currency: { type: String, enum: ['INR', 'USD'], default: 'USD' },
    ruleSetKey: { type: String, enum: ['standard', 'aggressive', 'vip', 'custom'], default: 'standard' },
    profitTargetPhase1: { type: Number, required: true },
    profitTargetPhase2: { type: Number },
    dailyLossPercent: { type: Number, default: 5 },
    totalLossPercent: { type: Number, default: 10 },
    minTradingDays: { type: Number, default: 3 },
    consistencyRulePercent: { type: Number, default: 40 },
    leverage: { type: Number, default: 100 },
    profitSplit: { type: Number, default: 80 },
    maxPositions: { type: Number, default: 10 },
    maxLotSize: { type: Number, default: 5 },
    scalingEnabled: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);

challengePlanSchema.index({ accountSize: 1, challengeType: 1 }, { unique: true });

export const ChallengePlan = model<IChallengePlan>('ChallengePlan', challengePlanSchema);
