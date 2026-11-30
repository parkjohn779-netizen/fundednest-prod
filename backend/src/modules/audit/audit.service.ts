import { AuditLog } from '../../models/AuditLog';

export interface AuditEntry {
  actorId?: string;
  actorRole?: string;
  action: string;
  targetType: string;
  targetId?: string;
  ip?: string;
  deviceFingerprint?: string;
  metadata?: Record<string, unknown>;
}

export const AuditService = {
  async log(entry: AuditEntry): Promise<void> {
    await AuditLog.create({
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      ip: entry.ip,
      deviceFingerprint: entry.deviceFingerprint,
      metadata: entry.metadata ?? {},
    });
  },
};
