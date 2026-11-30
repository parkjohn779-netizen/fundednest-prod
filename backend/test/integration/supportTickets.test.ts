import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { SupportTicket } from '../../src/models/SupportTicket';
import { SupportService } from '../../src/modules/support/support.service';
import { Notification } from '../../src/models/Notification';
import type { AuthPayload } from '../../src/common/types/express';

async function seedTrader(): Promise<{ userId: string; auth: AuthPayload }> {
  const user = await User.create({
    fullName: 'Ticket Trader',
    email: `ticket-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
  });
  return { userId: String(user._id), auth: { sub: String(user._id), role: 'trader', email: user.email, tokenVersion: 0 } };
}

function staffAuth(): AuthPayload {
  return { sub: String(new Types.ObjectId()), role: 'admin', email: 'admin@example.com', tokenVersion: 0 };
}

describe('SupportService', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('creates a ticket with the opening message and notifies admins', async () => {
    const { auth } = await seedTrader();

    const ticket = await SupportService.createTicket(auth, {
      category: 'payouts',
      subject: 'Payout question',
      message: 'When does my payout window open for this account?',
    });

    expect(ticket.status).toBe('open');
    expect(ticket.messages).toHaveLength(1);
    expect(ticket.messages[0].authorRole).toBe('trader');

    // notifyAdmins prefixes titles with the severity tag.
    const adminAlert = await Notification.findOne({ audience: 'admin', title: /New support ticket/ });
    expect(adminAlert).not.toBeNull();
  });

  it('rejects creating a ticket against someone else\'s trading account', async () => {
    const { auth } = await seedTrader();

    await expect(
      SupportService.createTicket(auth, {
        category: 'technical',
        subject: 'Account issue',
        message: 'Something is wrong with this account.',
        tradingAccountId: String(new Types.ObjectId()),
      }),
    ).rejects.toThrow(/does not belong/);
  });

  it('hides other traders\' tickets behind a 404 - existence is not probeable', async () => {
    const { auth: owner } = await seedTrader();
    const { auth: other } = await seedTrader();
    const ticket = await SupportService.createTicket(owner, {
      category: 'other',
      subject: 'Private matter',
      message: 'This should only be visible to me and staff.',
    });

    await expect(SupportService.getById(String(ticket._id), other)).rejects.toMatchObject({ statusCode: 404 });

    const asStaff = await SupportService.getById(String(ticket._id), staffAuth());
    expect(asStaff.subject).toBe('Private matter');
  });

  it('staff reply flips status to answered and notifies the trader; trader reply flips it back to open', async () => {
    const { userId, auth } = await seedTrader();
    const ticket = await SupportService.createTicket(auth, {
      category: 'trading_platform',
      subject: 'Chart issue',
      message: 'My chart does not load on the terminal page.',
    });

    const afterStaff = await SupportService.reply(String(ticket._id), staffAuth(), 'Please try a hard refresh and confirm.');
    expect(afterStaff.status).toBe('answered');
    expect(afterStaff.messages).toHaveLength(2);
    expect(afterStaff.messages[1].authorRole).toBe('staff');

    const traderNote = await Notification.findOne({ userId, category: 'support_reply' });
    expect(traderNote).not.toBeNull();

    const afterTrader = await SupportService.reply(String(ticket._id), auth, 'Still broken after refresh.');
    expect(afterTrader.status).toBe('open');
  });

  it('resolving closes the ticket and a trader reply reopens it', async () => {
    const { auth } = await seedTrader();
    const ticket = await SupportService.createTicket(auth, {
      category: 'rules',
      subject: 'Rule clarification',
      message: 'Does the holding rule apply to my older account?',
    });

    const resolved = await SupportService.resolve(String(ticket._id), staffAuth());
    expect(resolved.status).toBe('resolved');
    expect(resolved.resolvedAt).toBeDefined();

    const reopened = await SupportService.reply(String(ticket._id), auth, 'One more question on this.');
    expect(reopened.status).toBe('open');
    expect(reopened.resolvedAt).toBeUndefined();
  });

  it('admin list filters by status', async () => {
    const { auth } = await seedTrader();
    await SupportService.createTicket(auth, { category: 'other', subject: 'A', message: 'First ticket message here.' });
    const b = await SupportService.createTicket(auth, { category: 'other', subject: 'B', message: 'Second ticket message here.' });
    await SupportService.resolve(String(b._id), staffAuth());

    const open = await SupportService.listForAdmin('open', 1, 10);
    const resolved = await SupportService.listForAdmin('resolved', 1, 10);
    expect(open.total).toBe(1);
    expect(resolved.total).toBe(1);
    expect(await SupportTicket.countDocuments({})).toBe(2);
  });
});
