import { Schema, model, Document, Types } from 'mongoose';

export interface IDeviceSession extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  deviceFingerprint: string;
  refreshTokenHash: string;
  userAgent?: string;
  ip: string;
  isRevoked: boolean;
  lastUsedAt: Date;
  expiresAt: Date;
  /** When the user last actually logged in. Carried across refreshes, so rotation can't extend a session forever. Absent on older sessions, which use createdAt. */
  sessionStartedAt?: Date;
  createdAt: Date;
}

const deviceSessionSchema = new Schema<IDeviceSession>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    deviceFingerprint: { type: String, required: true, index: true },
    refreshTokenHash: { type: String, required: true },
    userAgent: { type: String },
    ip: { type: String, required: true },
    isRevoked: { type: Boolean, default: false },
    lastUsedAt: { type: Date, default: () => new Date() },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
    sessionStartedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

deviceSessionSchema.index({ userId: 1, deviceFingerprint: 1 });

export const DeviceSession = model<IDeviceSession>('DeviceSession', deviceSessionSchema);
