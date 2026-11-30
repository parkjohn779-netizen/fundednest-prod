import { User } from '../../models/User';
import { AppError } from '../../common/errors/AppError';
import { AuditService } from '../audit/audit.service';
import { escapeRegex } from '../../common/utils/format';

export interface UpdateProfileInput {
  fullName?: string;
  mobile?: string;
  country?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}

export const UsersService = {
  async getById(userId: string) {
    const user = await User.findById(userId);
    if (!user) throw AppError.notFound('User not found');
    return user;
  },

  async updateProfile(userId: string, input: UpdateProfileInput) {
    const user = await User.findByIdAndUpdate(userId, input, { new: true });
    if (!user) throw AppError.notFound('User not found');

    await AuditService.log({
      actorId: userId,
      action: 'users.profile_updated',
      targetType: 'User',
      targetId: userId,
      metadata: { ...input },
    });

    return user;
  },

  async listForAdmin(search: string | undefined, page: number, limit: number) {
    const query: Record<string, unknown> = { role: 'trader' };
    if (search) {
      const pattern = escapeRegex(search);
      query.$or = [{ fullName: { $regex: pattern, $options: 'i' } }, { email: { $regex: pattern, $options: 'i' } }];
    }

    const [items, total] = await Promise.all([
      User.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      User.countDocuments(query),
    ]);

    return { items, total };
  },
};
