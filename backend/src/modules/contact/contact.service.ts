import { ContactMessage } from '../../models/ContactMessage';
import { NotificationService } from '../notifications/notification.service';
import { AppError } from '../../common/errors/AppError';

export const ContactService = {
  async submit(input: { name: string; email: string; subject: string; message: string }) {
    const contactMessage = await ContactMessage.create(input);

    // Not tied to any existing account (a contact submission can come from
    // a stranger who's never signed up), so this is a system-level admin
    // alert with no subject userId - same shape as the market-data alerts
    // in adminAlert.ts. Dashboard-only, no email - see that file's history.
    await NotificationService.create({
      audience: 'admin',
      category: 'system',
      title: 'New contact form message',
      message: `${input.name} (${input.email}): ${input.subject}`,
      link: '/admin/contact',
    });

    return contactMessage;
  },

  async listForAdmin(page: number, limit: number) {
    const [items, total] = await Promise.all([
      ContactMessage.find()
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      ContactMessage.countDocuments(),
    ]);
    return { items, total };
  },

  async markRead(id: string) {
    const message = await ContactMessage.findByIdAndUpdate(id, { isRead: true }, { new: true });
    if (!message) throw AppError.notFound('Contact message not found');
    return message;
  },
};
