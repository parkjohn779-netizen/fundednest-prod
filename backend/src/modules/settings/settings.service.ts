import { SystemSetting } from '../../models/SystemSetting';
import { AuditService } from '../audit/audit.service';

export const SettingsService = {
  async get(key: string) {
    return SystemSetting.findOne({ key });
  },

  async getAll() {
    return SystemSetting.find().sort({ key: 1 });
  },

  async set(key: string, value: unknown, adminId: string, description?: string) {
    const setting = await SystemSetting.findOneAndUpdate(
      { key },
      { value, description, updatedBy: adminId },
      { upsert: true, new: true },
    );

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'settings.updated',
      targetType: 'SystemSetting',
      targetId: key,
      metadata: { value },
    });

    return setting;
  },
};
