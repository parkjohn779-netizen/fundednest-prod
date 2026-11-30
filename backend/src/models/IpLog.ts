import { Schema, model, Document, Types } from 'mongoose';

export interface IIpLog extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  ip: string;
  isVpn: boolean;
  isProxy: boolean;
  isTor: boolean;
  countryCode?: string;
  asn?: string;
  context: 'login' | 'register' | 'trade' | 'payment' | 'admin_action';
  createdAt: Date;
}

const ipLogSchema = new Schema<IIpLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    ip: { type: String, required: true, index: true },
    isVpn: { type: Boolean, default: false },
    isProxy: { type: Boolean, default: false },
    isTor: { type: Boolean, default: false },
    countryCode: { type: String },
    asn: { type: String },
    context: { type: String, enum: ['login', 'register', 'trade', 'payment', 'admin_action'], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

ipLogSchema.index({ ip: 1, createdAt: -1 });

export const IpLog = model<IIpLog>('IpLog', ipLogSchema);
