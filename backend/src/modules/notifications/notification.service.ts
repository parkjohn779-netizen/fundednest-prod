import { Notification, NotificationAudience, NotificationCategory } from '../../models/Notification';
import { emitToSocketBus } from '../../sockets/socketBus';

export interface CreateNotificationInput {
  /** Omit for system-level admin alerts that aren't about any particular trader. */
  userId?: string;
  audience: NotificationAudience;
  category: NotificationCategory;
  title: string;
  message: string;
  link?: string;
}

export const NotificationService = {
  async create(input: CreateNotificationInput) {
    const notification = await Notification.create(input);
    emitToSocketBus('notification:new', notification.toObject());

    if (['fraud_alert'].includes(input.category)) {
      emitToSocketBus('admin:fraud_alert', notification.toObject());
    }
    if (['risk_alert'].includes(input.category)) {
      emitToSocketBus('admin:risk_alert', notification.toObject());
    }
    if (['payout_update'].includes(input.category)) {
      emitToSocketBus('admin:payout_alert', notification.toObject());
    }

    return notification;
  },

  async markRead(notificationId: string, userId: string, audience: NotificationAudience) {
    // 'admin' notifications carry the *subject* trader's id in `userId`
    // (see below), not any particular admin's - so any staff member viewing
    // the shared admin feed must be able to mark it read, not just whichever
    // user happens to match that stored id (which would almost never be the
    // querying admin).
    const filter = audience === 'admin' ? { _id: notificationId, audience: 'admin' as const } : { _id: notificationId, userId, audience: 'trader' as const };
    return Notification.findOneAndUpdate(filter, { isRead: true }, { new: true });
  },

  async listForUser(userId: string, audience: NotificationAudience, page = 1, limit = 50) {
    // Every admin-audience notification is a shared feed for all staff, not
    // per-recipient - its `userId` field records which trader the alert is
    // *about* (e.g. a fraud/payout alert), not who should see it. Scoping
    // this query to `userId === the querying admin's own id` would only
    // ever match by coincidence, silently leaving the notification center
    // empty for every admin even though real-time toasts (room-broadcast,
    // not userId-scoped) work fine.
    const query = audience === 'admin' ? { audience: 'admin' as const } : { userId, audience: 'trader' as const };
    const [items, total] = await Promise.all([
      Notification.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Notification.countDocuments(query),
    ]);
    return { items, total };
  },
};
