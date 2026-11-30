import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { ContactMessage } from '../../src/models/ContactMessage';
import { Notification } from '../../src/models/Notification';
import { ContactService } from '../../src/modules/contact/contact.service';

describe('ContactService', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('persists the message and creates a dashboard-only admin notification (no subject userId, no email)', async () => {
    const input = { name: 'Jane Trader', email: 'jane@example.com', subject: 'Payout question', message: 'When does my payout land?' };
    const saved = await ContactService.submit(input);

    expect(saved.name).toBe(input.name);
    expect(saved.email).toBe(input.email);
    expect(saved.isRead).toBe(false);

    const stored = await ContactMessage.findById(saved._id);
    expect(stored?.subject).toBe(input.subject);

    const notification = await Notification.findOne({ category: 'system', title: 'New contact form message' });
    expect(notification).not.toBeNull();
    expect(notification?.audience).toBe('admin');
    expect(notification?.userId).toBeUndefined();
    expect(notification?.message).toContain(input.email);
  });

  it('lists messages newest-first and paginates', async () => {
    for (let i = 0; i < 3; i++) {
      await ContactService.submit({ name: `Trader ${i}`, email: `t${i}@example.com`, subject: `Subject ${i}`, message: 'msg' });
    }

    const { items, total } = await ContactService.listForAdmin(1, 2);
    expect(total).toBe(3);
    expect(items).toHaveLength(2);
    expect(items[0].subject).toBe('Subject 2');
  });

  it('marks a message read', async () => {
    const saved = await ContactService.submit({ name: 'Jane', email: 'jane@example.com', subject: 'Hi', message: 'msg' });
    expect(saved.isRead).toBe(false);

    const updated = await ContactService.markRead(String(saved._id));
    expect(updated.isRead).toBe(true);
  });
});
