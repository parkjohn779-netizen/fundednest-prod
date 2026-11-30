import bcrypt from 'bcryptjs';
import { User } from '../models/User';
import { AdminUser, ADMIN_PERMISSIONS } from '../models/AdminUser';
import { env } from '../config/env';
import { logger } from '../config/logger';

export async function seedAdmin(): Promise<void> {
  const existing = await User.findOne({ email: env.SEED_ADMIN_EMAIL });
  if (existing) {
    logger.info({ email: env.SEED_ADMIN_EMAIL }, 'Seed admin already exists, skipping');
    return;
  }

  const passwordHash = await bcrypt.hash(env.SEED_ADMIN_PASSWORD, env.BCRYPT_SALT_ROUNDS);

  const user = await User.create({
    fullName: 'FundedNest Super Admin',
    email: env.SEED_ADMIN_EMAIL,
    passwordHash,
    role: 'super_admin',
    isEmailVerified: true,
  });

  await AdminUser.create({
    userId: user._id,
    role: 'super_admin',
    permissions: [...ADMIN_PERMISSIONS],
    department: 'Executive',
    isActive: true,
  });

  logger.info({ email: env.SEED_ADMIN_EMAIL }, 'Seed admin created — change the password immediately after first login');
}
