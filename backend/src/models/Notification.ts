import { Schema, model, Document, Types } from 'mongoose';

export type NotificationAudience = 'trader' | 'admin';
export type NotificationCategory =
  | 'account_created'
  | 'rule_warning'
  | 'account_breached'
  | 'account_passed'
  | 'account_funded'
  | 'account_scaled'
  | 'account_adjustment'
  | 'payout_update'
  | 'fraud_alert'
  | 'risk_alert'
  | 'support_reply'
  | 'support_resolved'
  | 'system';

export interface INotification extends Document {
  _id: Types.ObjectId;
  /** The trader this alert is *about* (fraud/payout/etc.) - omitted for system-level admin alerts (e.g. a market-data outage) that aren't about any particular user. */
  userId?: Types.ObjectId;
  audience: NotificationAudience;
  category: NotificationCategory;
  title: string;
  message: string;
  isRead: boolean;
  link?: string;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    audience: { type: String, enum: ['trader', 'admin'], required: true, index: true },
    category: {
      type: String,
      enum: [
        'account_created',
        'rule_warning',
        'account_breached',
        'account_passed',
        'account_funded',
        'account_adjustment',
        'account_scaled',
        'payout_update',
        'fraud_alert',
        'risk_alert',
        'support_reply',
        'support_resolved',
        'system',
      ],
      required: true,
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    isRead: { type: Boolean, default: false, index: true },
    link: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// Matches listForUser's exact query+sort shape for both audiences (admin's
// shared feed filters on audience alone; a trader's feed adds userId) -
// without this compound index, that query only had single-field indexes
// on userId/audience to choose from, neither of which can also serve the
// createdAt sort without an in-memory sort step as the collection grows.
notificationSchema.index({ audience: 1, userId: 1, createdAt: -1 });

export const Notification = model<INotification>('Notification', notificationSchema);
