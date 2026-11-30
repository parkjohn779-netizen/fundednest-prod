import { Types } from 'mongoose';
import { SupportTicket, ISupportTicket, TicketCategory } from '../../models/SupportTicket';
import { TradingAccount } from '../../models/TradingAccount';
import { User } from '../../models/User';
import { AppError } from '../../common/errors/AppError';
import { NotificationService } from '../notifications/notification.service';
import { EmailService } from '../notifications/email.service';
import { renderEmailLayout } from '../notifications/templates/emailLayout';
import { notifyAdmins } from '../notifications/adminAlert';
import { AuditService } from '../audit/audit.service';
import { AuthPayload } from '../../common/types/express';
import { env } from '../../config/env';

const STAFF_ROLES = ['admin', 'super_admin', 'risk_manager'];

function isStaff(auth: AuthPayload): boolean {
  return STAFF_ROLES.includes(auth.role);
}

function assertTicketAccess(ticket: ISupportTicket, auth: AuthPayload): void {
  if (isStaff(auth)) return;
  if (String(ticket.userId) === auth.sub) return;
  // Same not-found-shaped rejection the rest of the codebase uses for
  // ownership failures - existence of someone else's ticket id is not
  // information a trader should be able to probe.
  throw AppError.notFound('Ticket not found');
}

export const SupportService = {
  async createTicket(
    auth: AuthPayload,
    input: { category: TicketCategory; subject: string; message: string; tradingAccountId?: string },
  ): Promise<ISupportTicket> {
    if (input.tradingAccountId) {
      const owns = await TradingAccount.exists({ _id: input.tradingAccountId, userId: auth.sub });
      if (!owns) throw AppError.badRequest('That trading account does not belong to you');
    }

    const ticket = await SupportTicket.create({
      userId: new Types.ObjectId(auth.sub),
      tradingAccountId: input.tradingAccountId,
      category: input.category,
      subject: input.subject,
      status: 'open',
      messages: [{ authorId: new Types.ObjectId(auth.sub), authorRole: 'trader', body: input.message, createdAt: new Date() }],
    });

    await notifyAdmins({
      title: 'New support ticket',
      message: `${input.category.replace(/_/g, ' ')}: ${input.subject}`,
      severity: 'medium',
      link: '/admin/support',
    });

    return ticket;
  },

  async listMine(auth: AuthPayload, page: number, limit: number): Promise<{ items: ISupportTicket[]; total: number }> {
    const filter = { userId: auth.sub };
    const [items, total] = await Promise.all([
      SupportTicket.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean<ISupportTicket[]>(),
      SupportTicket.countDocuments(filter),
    ]);
    return { items, total };
  },

  async listForAdmin(status: string | undefined, page: number, limit: number): Promise<{ items: unknown[]; total: number }> {
    const filter = status ? { status } : {};
    const [items, total] = await Promise.all([
      SupportTicket.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('userId', 'fullName email')
        .populate('tradingAccountId', 'accountNumber')
        .lean(),
      SupportTicket.countDocuments(filter),
    ]);
    return { items, total };
  },

  async getById(ticketId: string, auth: AuthPayload): Promise<ISupportTicket> {
    const query = SupportTicket.findById(ticketId);
    const ticket = await (isStaff(auth)
      ? query.populate('userId', 'fullName email').populate('tradingAccountId', 'accountNumber')
      : query);
    if (!ticket) throw AppError.notFound('Ticket not found');
    assertTicketAccess(ticket, auth);
    return ticket;
  },

  async reply(ticketId: string, auth: AuthPayload, body: string): Promise<ISupportTicket> {
    const ticket = await SupportTicket.findById(ticketId);
    if (!ticket) throw AppError.notFound('Ticket not found');
    assertTicketAccess(ticket, auth);

    const staff = isStaff(auth);
    // Trader replies (even on answered/resolved tickets) put the ball back
    // in support's court; staff replies hand it to the trader.
    const nextStatus = staff ? 'answered' : 'open';

    const updated = await SupportTicket.findByIdAndUpdate(
      ticketId,
      {
        $push: { messages: { authorId: new Types.ObjectId(auth.sub), authorRole: staff ? 'staff' : 'trader', body, createdAt: new Date() } },
        // Any reply reopens a resolved ticket into the active flow.
        $set: { status: nextStatus },
        $unset: { resolvedAt: '' },
      },
      { new: true },
    );
    if (!updated) throw AppError.notFound('Ticket not found');

    if (staff) {
      await NotificationService.create({
        userId: String(ticket.userId),
        audience: 'trader',
        category: 'support_reply',
        title: 'Support replied to your ticket',
        message: `"${ticket.subject}" has a new reply from our team.`,
        link: '/dashboard/support',
      });
      const user = await User.findById(ticket.userId).select('email fullName');
      if (user) {
        await EmailService.send({
          to: user.email,
          subject: `Support reply — ${ticket.subject}`,
          html: renderEmailLayout({
            heading: 'Our team has replied',
            intro: `Hi ${user.fullName?.split(' ')[0] ?? 'trader'}, your support ticket "${ticket.subject}" has a new reply. Open your dashboard to read it and respond.`,
            ctaLabel: 'View Ticket',
            ctaHref: `${env.CLIENT_URL}/dashboard/support`,
            preheader: 'New reply on your FundedNest support ticket',
          }),
        });
      }
    } else {
      await notifyAdmins({
        title: 'Support ticket reply',
        message: `Trader replied on "${ticket.subject}"`,
        severity: 'medium',
        link: '/admin/support',
      });
    }

    return updated;
  },

  async resolve(ticketId: string, auth: AuthPayload): Promise<ISupportTicket> {
    const ticket = await SupportTicket.findById(ticketId);
    if (!ticket) throw AppError.notFound('Ticket not found');
    assertTicketAccess(ticket, auth);

    const updated = await SupportTicket.findByIdAndUpdate(
      ticketId,
      { $set: { status: 'resolved', resolvedAt: new Date() } },
      { new: true },
    );
    if (!updated) throw AppError.notFound('Ticket not found');

    if (isStaff(auth)) {
      await AuditService.log({
        actorId: auth.sub,
        actorRole: auth.role,
        action: 'support.ticket_resolved',
        targetType: 'SupportTicket',
        targetId: ticketId,
        metadata: { subject: ticket.subject },
      });
      await NotificationService.create({
        userId: String(ticket.userId),
        audience: 'trader',
        category: 'support_resolved',
        title: 'Support ticket resolved',
        message: `"${ticket.subject}" has been marked resolved. Reply any time to reopen it.`,
        link: '/dashboard/support',
      });
    }

    return updated;
  },
};
