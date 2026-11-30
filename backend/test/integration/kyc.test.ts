import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { createApp } from '../../src/app';
import { User } from '../../src/models/User';
import { TradingAccount } from '../../src/models/TradingAccount';
import { signAccessToken } from '../../src/modules/auth/jwt.util';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { detectDocumentType } from '../../src/modules/kyc/kyc.service';

const app = createApp();
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const PDF = Buffer.from('%PDF-1.7\n%test document\n');
let seq = 0;

async function login(role: string, overrides: Record<string, unknown> = {}) {
  seq += 1;
  const user = await User.create({ fullName: 'Kyc Test', email: `kyc${seq}@example.com`, passwordHash: 'x', role, isEmailVerified: true, ...overrides });
  return { user, auth: `Bearer ${signAccessToken({ sub: String(user._id), role: role as never, email: user.email, tokenVersion: 0 })}` };
}

const submit = (auth: string, identity: Buffer, address: Buffer) =>
  request(app).post('/api/kyc').set('Authorization', auth).attach('identity', identity, 'passport.png').attach('address', address, 'bill.pdf');

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

describe('KYC', () => {
  it('recognises real documents by their content, not their name', () => {
    expect(detectDocumentType(PNG)).toBe('image/png');
    expect(detectDocumentType(PDF)).toBe('application/pdf');
    expect(detectDocumentType(Buffer.from('<script>alert(1)</script>'))).toBeNull();
  });

  it('accepts a submission, then refuses a second while it is under review', async () => {
    const { user, auth } = await login('trader');
    expect((await submit(auth, PNG, PDF)).status).toBe(201);
    expect((await User.findById(user._id))?.kycStatus).toBe('pending');
    expect((await submit(auth, PNG, PDF)).status).toBe(400);
  });

  it('refuses a file that only pretends to be a document', async () => {
    const { auth } = await login('trader');
    const res = await submit(auth, Buffer.from('<html><script>steal()</script></html>'), PDF);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/JPEG, PNG or PDF/);
  });

  it('lets staff with 2FA view and approve, which unlocks payouts', async () => {
    const { user, auth } = await login('trader');
    await submit(auth, PNG, PDF);
    const { auth: staff } = await login('admin', { twoFactorEnabled: true });

    const list = await request(app).get('/api/kyc/admin?status=pending').set('Authorization', staff);
    const id = list.body.data.items[0]._id;
    const doc = await request(app).get(`/api/kyc/admin/${id}/documents/0`).set('Authorization', staff);
    expect(doc.status).toBe(200);
    expect(doc.headers['content-type']).toBe('image/png');

    const account = await TradingAccount.create({
      userId: user._id, accountNumber: `K-${seq}`, tradingLogin: `k-${seq}`, tradingPasswordHash: 'x', accountKind: 'two_step', challengeType: 'two_step',
      ruleSetKey: 'standard', ruleSet: { ...buildRuleSet('standard', 'two_step'), minTradingDays: 0 }, accountSize: 100000, initialBalance: 100000,
      balance: 110000, equity: 110000, highestEquity: 110000, dayStartEquity: 110000, dayStartDate: '2026-11-02', phaseStartBalance: 100000,
      phaseStartedAt: new Date(), phase: 'funded', status: 'active', payoutEligible: true, profitSplit: 80,
    });
    const trader = { sub: String(user._id), role: 'trader' as const, email: user.email, tokenVersion: 0 };
    await expect(PayoutService.requestPayout(String(account._id), 100, 'bank_transfer', 'ACC-1234', trader)).rejects.toThrow(/Verify your identity/);

    expect((await request(app).post(`/api/kyc/admin/${id}/review`).set('Authorization', staff).send({ decision: 'approved' })).status).toBe(200);
    expect((await User.findById(user._id))?.kycStatus).toBe('approved');
    await expect(PayoutService.requestPayout(String(account._id), 100, 'bank_transfer', 'ACC-1234', trader)).resolves.toBeTruthy();
  });

  it('keeps documents away from traders and from staff without 2FA review rights', async () => {
    const { auth } = await login('trader');
    await submit(auth, PNG, PDF);
    expect((await request(app).get('/api/kyc/admin').set('Authorization', auth)).status).toBe(403);

    const { auth: staffNo2fa } = await login('admin');
    const list = await request(app).get('/api/kyc/admin').set('Authorization', staffNo2fa);
    const review = await request(app).post(`/api/kyc/admin/${list.body.data.items[0]._id}/review`).set('Authorization', staffNo2fa).send({ decision: 'approved' });
    expect(review.status).toBe(403);
  });
});
