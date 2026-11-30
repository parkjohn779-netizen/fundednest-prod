import { Schema, model, Document, Types } from 'mongoose';
import { generateReferralCode } from '../common/utils/generators';

export type UserRole = 'trader' | 'admin' | 'super_admin' | 'risk_manager' | 'support';

export interface IUser extends Document {
  _id: Types.ObjectId;
  fullName: string;
  email: string;
  passwordHash: string;
  mobile?: string;
  country?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  role: UserRole;
  isEmailVerified: boolean;
  /** Identity verification. Must be 'approved' before any payout. */
  kycStatus: 'none' | 'pending' | 'approved' | 'rejected';
  mustResetPassword: boolean;
  emailVerificationTokenHash?: string;
  emailVerificationExpiresAt?: Date;
  passwordResetTokenHash?: string;
  passwordResetTokenExpiresAt?: Date;
  tokenVersion: number;
  twoFactorEnabled: boolean;
  twoFactorSecret?: string;
  /** The newest TOTP step already used, so a code can't be replayed. */
  twoFactorLastTimeStep?: number;
  twoFactorBackupCodes: string[];
  status: 'active' | 'suspended' | 'banned';
  riskScoreId?: Types.ObjectId;
  lastLoginAt?: Date;
  lastLoginIp?: string;
  referralCode: string;
  referredBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    mobile: { type: String, trim: true, maxlength: 20 },
    country: { type: String, trim: true, maxlength: 56 },
    address: { type: String, trim: true, maxlength: 200 },
    city: { type: String, trim: true, maxlength: 100 },
    state: { type: String, trim: true, maxlength: 100 },
    postalCode: { type: String, trim: true, maxlength: 20 },
    role: { type: String, enum: ['trader', 'admin', 'super_admin', 'risk_manager', 'support'], default: 'trader', index: true },
    isEmailVerified: { type: Boolean, default: false },
    kycStatus: { type: String, enum: ['none', 'pending', 'approved', 'rejected'], default: 'none' },
    mustResetPassword: { type: Boolean, default: false },
    emailVerificationTokenHash: { type: String, select: false },
    emailVerificationExpiresAt: { type: Date, select: false },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetTokenExpiresAt: { type: Date, select: false },
    tokenVersion: { type: Number, default: 0 },
    twoFactorEnabled: { type: Boolean, default: false },
    twoFactorSecret: { type: String, select: false },
    twoFactorLastTimeStep: { type: Number, select: false },
    twoFactorBackupCodes: { type: [String], select: false, default: [] },
    status: { type: String, enum: ['active', 'suspended', 'banned'], default: 'active', index: true },
    riskScoreId: { type: Schema.Types.ObjectId, ref: 'RiskScore' },
    lastLoginAt: { type: Date },
    lastLoginIp: { type: String },
    referralCode: { type: String, unique: true, index: true },
    referredBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

userSchema.index({ createdAt: -1 });

userSchema.pre('validate', function (next) {
  if (!this.referralCode) this.referralCode = generateReferralCode();
  next();
});

export const User = model<IUser>('User', userSchema);
