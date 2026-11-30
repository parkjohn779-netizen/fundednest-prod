import { Schema, model, Document, Types } from 'mongoose';

export type AdminRole = 'super_admin' | 'admin' | 'risk_manager' | 'support' | 'finance';

export const ADMIN_PERMISSIONS = [
  'accounts.create',
  'accounts.manage',
  'accounts.delete',
  'traders.view',
  'traders.impersonate',
  'payouts.review',
  'payouts.approve',
  'risk.manage',
  'fraud.review',
  'settings.manage',
  'admins.manage',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export interface IAdminUser extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  role: AdminRole;
  permissions: AdminPermission[];
  department?: string;
  allowedIps: string[];
  isActive: boolean;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const adminUserSchema = new Schema<IAdminUser>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    role: { type: String, enum: ['super_admin', 'admin', 'risk_manager', 'support', 'finance'], required: true },
    permissions: [{ type: String, enum: ADMIN_PERMISSIONS }],
    department: { type: String },
    allowedIps: [{ type: String }],
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

export const AdminUser = model<IAdminUser>('AdminUser', adminUserSchema);
