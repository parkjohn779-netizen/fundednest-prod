import { Schema, model, Document, Types } from 'mongoose';

export interface IApiKey extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  label: string;
  keyHash: string;
  keyPrefix: string;
  lastUsedAt?: Date;
  revokedAt?: Date;
  /** Trade-event push delivery, opt-in per key - see modules/api-keys/webhookDelivery.service.ts. */
  webhookUrl?: string;
  /** Plaintext by design, unlike keyHash: the server must actively sign outgoing webhooks with this on every trade event, not just verify an inbound credential - there's no way to do that from a one-way hash. Never returned to anyone but the owning user. */
  webhookSecret?: string;
  createdAt: Date;
  updatedAt: Date;
}

const apiKeySchema = new Schema<IApiKey>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    label: { type: String, required: true, trim: true },
    // sha256 hash, not bcrypt: API keys are high-entropy already (unlike
    // passwords) and we need a fast indexed lookup by key on every request,
    // not a slow verify against a candidate we've already narrowed down to.
    keyHash: { type: String, required: true, unique: true, index: true },
    keyPrefix: { type: String, required: true },
    lastUsedAt: { type: Date },
    revokedAt: { type: Date },
    webhookUrl: { type: String },
    webhookSecret: { type: String, select: false },
  },
  { timestamps: true },
);

export const ApiKey = model<IApiKey>('ApiKey', apiKeySchema);
