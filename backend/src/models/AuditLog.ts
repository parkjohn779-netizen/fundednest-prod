import { Schema, model, Document, Types } from 'mongoose';

export interface IAuditLog extends Document {
  _id: Types.ObjectId;
  actorId?: Types.ObjectId;
  actorRole?: string;
  action: string;
  targetType: string;
  targetId?: string;
  ip?: string;
  deviceFingerprint?: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    actorRole: { type: String },
    action: { type: String, required: true, index: true },
    targetType: { type: String, required: true, index: true },
    targetId: { type: String, index: true },
    ip: { type: String },
    deviceFingerprint: { type: String },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false }, capped: undefined },
);

auditLogSchema.index({ createdAt: -1 });

// Audit logs are append-only: block updates and deletes at the model layer.
const BLOCKED_OPS = ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'] as const;
for (const op of BLOCKED_OPS) {
  auditLogSchema.pre(op as 'updateOne', function blockMutation() {
    throw new Error(`AuditLog records are immutable: ${op} is not permitted`);
  });
}
auditLogSchema.pre('save', function blockEdit(next) {
  if (!this.isNew) return next(new Error('AuditLog records are immutable'));
  next();
});

export const AuditLog = model<IAuditLog>('AuditLog', auditLogSchema);
