import { Schema, model, Document, Types } from 'mongoose';

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface IRiskScore extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  score: number;
  level: RiskLevel;
  factors: { type: string; weight: number }[];
  inReviewQueue: boolean;
  lastEvaluatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const riskScoreSchema = new Schema<IRiskScore>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    score: { type: Number, required: true, min: 0, max: 100 },
    level: { type: String, enum: ['low', 'medium', 'high', 'critical'], required: true, index: true },
    factors: [{ type: { type: String }, weight: { type: Number } }],
    inReviewQueue: { type: Boolean, default: false, index: true },
    lastEvaluatedAt: { type: Date, required: true },
  },
  { timestamps: true },
);

export const RiskScore = model<IRiskScore>('RiskScore', riskScoreSchema);
