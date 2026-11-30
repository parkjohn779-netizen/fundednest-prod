import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import Stripe from 'stripe';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { User } from '../../src/models/User';
import { Payment } from '../../src/models/Payment';
import { TradingAccount } from '../../src/models/TradingAccount';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';

beforeAll(async () => {
  await startTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

afterEach(async () => {
  await clearTestDb();
});

async function seedBreachedAccount() {
  const user = await User.create({ fullName: 'Reset Trader', email: 'reset@example.com', passwordHash: 'x', role: 'trader' });
  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: 'CGN-00000001',
    tradingLogin: 'TRD00000001',
    tradingPasswordHash: 'x',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: buildRuleSet('standard', 'two_step'),
    accountSize: 10000,
    initialBalance: 10000,
    balance: 8500,
    equity: 8500,
    highestEquity: 10000,
    dayStartEquity: 8500,
    dayStartDate: '2026-01-01',
    phaseStartBalance: 10000,
    status: 'breached',
    breachedAt: new Date(),
    breachReason: 'total_loss_breach',
  });
  return { user, account };
}

function fakeSession(paymentId: string, purpose: string): Stripe.Checkout.Session {
  return { id: 'cs_test_addon', payment_intent: 'pi_test_addon', metadata: { paymentId, purpose } } as unknown as Stripe.Checkout.Session;
}

describe('add-on purchases apply directly to the linked trading account', () => {
  it('reset purchase restores a breached account to phase_1/active', async () => {
    const { account } = await seedBreachedAccount();

    const payment = await Payment.create({
      userId: account.userId,
      provider: 'stripe',
      idempotencyKey: 'idem_reset_1',
      purpose: 'reset_purchase',
      tradingAccountId: account._id,
      amount: 1500,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: 'INV_RESET_1',
    });

    await PaymentsService.fulfillCheckoutSession(fakeSession(String(payment._id), 'reset_purchase'), 'evt_reset_1');

    const updated = await TradingAccount.findById(account._id);
    expect(updated?.status).toBe('active');
    expect(updated?.phase).toBe('phase_1');
    expect(updated?.equity).toBe(10000);
    expect(updated?.resetsUsed).toBe(1);
  });

  it('fast track purchase reduces minimum trading days to 1', async () => {
    const { account } = await seedBreachedAccount();

    const payment = await Payment.create({
      userId: account.userId,
      provider: 'stripe',
      idempotencyKey: 'idem_fast_1',
      purpose: 'fast_track',
      tradingAccountId: account._id,
      amount: 2000,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: 'INV_FAST_1',
    });

    await PaymentsService.fulfillCheckoutSession(fakeSession(String(payment._id), 'fast_track'), 'evt_fast_1');

    const updated = await TradingAccount.findById(account._id);
    expect(updated?.fastTrack).toBe(true);
    expect(updated?.ruleSet.minTradingDays).toBe(1);
  });

  it('loss protection purchase flags the account for one-time forgiveness', async () => {
    const { account } = await seedBreachedAccount();

    const payment = await Payment.create({
      userId: account.userId,
      provider: 'stripe',
      idempotencyKey: 'idem_lp_1',
      purpose: 'loss_protection',
      tradingAccountId: account._id,
      amount: 1000,
      currency: 'USD',
      status: 'pending',
      invoiceNumber: 'INV_LP_1',
    });

    await PaymentsService.fulfillCheckoutSession(fakeSession(String(payment._id), 'loss_protection'), 'evt_lp_1');

    const updated = await TradingAccount.findById(account._id);
    expect(updated?.lossProtection).toBe(true);
  });
});
