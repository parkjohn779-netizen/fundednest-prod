import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { Payout } from '../../src/models/Payout';
import { PayoutCertificate } from '../../src/models/PayoutCertificate';
import { AuditLog } from '../../src/models/AuditLog';
import { User } from '../../src/models/User';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { CertificateService } from '../../src/modules/certificates/certificate.service';

const ADMIN = { id: '6a54ba88a276ea4f9d966107', role: 'admin' };

async function seedFundedAccount(balance = 12_000) {
  const user = await User.create({
    fullName: 'Danya Shukla',
    email: `hist-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
    isEmailVerified: true,
    country: 'India',
  });
  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: `FN-HIST-${Date.now()}`,
    tradingLogin: `hist-login-${Date.now()}-${Math.random()}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: buildRuleSet('standard', 'two_step'),
    accountSize: 10_000,
    initialBalance: 10_000,
    balance,
    equity: balance,
    highestEquity: balance,
    dayStartEquity: balance,
    dayStartDate: new Date().toISOString().slice(0, 10),
    phaseStartBalance: 10_000,
    phase: 'funded',
    status: 'active',
    payoutEligible: true,
    profitSplit: 80,
  });
  return { user, account };
}

function validInput(accountId: string, overrides: Record<string, unknown> = {}) {
  return {
    tradingAccountId: accountId,
    requestedAmount: 500,
    // Evaluated after the trader is seeded, so it is in the past
    // relative to "now" but not before registration.
    paidAt: new Date().toISOString(),
    payoutMethod: 'bank_transfer',
    paymentReference: 'UTR-3832-JULY',
    ...overrides,
  };
}

describe('PayoutService.recordHistoricalPayout', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });

  it('records a real past transfer as a paid payout and issues a certificate', async () => {
    const { account } = await seedFundedAccount();

    const result = await PayoutService.recordHistoricalPayout(validInput(String(account._id)), ADMIN);

    expect(result.payout.status).toBe('paid');
    expect(result.payout.origin).toBe('historical_backfill');
    expect(result.payout.paymentReference).toBe('UTR-3832-JULY');
    expect(String(result.payout.recordedBy)).toBe(ADMIN.id);
    // 80% split taken from the account, not guessed.
    expect(result.payout.traderShare).toBe(400);
    expect(result.payout.firmShare).toBe(100);

    expect(result.certificate).not.toBeNull();
    expect(result.certificate!.traderName).toBe('Danya Shukla');
    expect(result.certificate!.country).toBe('India');
    // Issued privately - publishing is a separate, consented act.
    expect(result.certificate!.publiclyListed).toBe(false);
  });

  it('the backfilled payout reduces the account’s remaining withdrawable profit', async () => {
    const { account } = await seedFundedAccount(12_000);

    const before = await PayoutService.getEligibility(String(account._id));
    await PayoutService.recordHistoricalPayout(validInput(String(account._id)), ADMIN);
    const after = await PayoutService.getEligibility(String(account._id));

    // Money that genuinely left must not remain withdrawable a second time.
    expect(after.availableProfit).toBe(before.availableProfit - 500);
  });

  it('refuses to record the same real-world transaction twice', async () => {
    const { account } = await seedFundedAccount();
    await PayoutService.recordHistoricalPayout(validInput(String(account._id)), ADMIN);

    await expect(
      PayoutService.recordHistoricalPayout(validInput(String(account._id)), ADMIN),
    ).rejects.toThrow(/already been recorded/i);

    expect(await Payout.countDocuments({ paymentReference: 'UTR-3832-JULY' })).toBe(1);
  });

  it('requires a real payment reference', async () => {
    const { account } = await seedFundedAccount();

    await expect(
      PayoutService.recordHistoricalPayout(validInput(String(account._id), { paymentReference: 'x' }), ADMIN),
    ).rejects.toThrow(/payment reference/i);

    expect(await Payout.countDocuments({})).toBe(0);
  });

  it('rejects an invented recipient - the account must actually exist', async () => {
    await expect(
      PayoutService.recordHistoricalPayout(validInput('6a54ba88a276ea4f9d966999'), ADMIN),
    ).rejects.toThrow(/account not found/i);
  });

  it('rejects a future date and a date before the trader registered', async () => {
    const { account } = await seedFundedAccount();

    await expect(
      PayoutService.recordHistoricalPayout(
        validInput(String(account._id), { paidAt: new Date(Date.now() + 86_400_000).toISOString() }),
        ADMIN,
      ),
    ).rejects.toThrow(/cannot be dated in the future/i);

    await expect(
      PayoutService.recordHistoricalPayout(
        validInput(String(account._id), { paidAt: '2020-01-01T00:00:00.000Z', paymentReference: 'UTR-OLD' }),
        ADMIN,
      ),
    ).rejects.toThrow(/before this trader registered/i);
  });

  it('rejects a non-positive amount', async () => {
    const { account } = await seedFundedAccount();
    await expect(
      PayoutService.recordHistoricalPayout(validInput(String(account._id), { requestedAmount: 0 }), ADMIN),
    ).rejects.toThrow(/greater than zero/i);
  });

  it('flags - but does not silently swallow - a backfill beyond available profit', async () => {
    // Balance barely above the initial deposit, so almost nothing is
    // genuinely withdrawable; a large backfill here should be visible.
    const { account } = await seedFundedAccount(10_100);

    const result = await PayoutService.recordHistoricalPayout(
      validInput(String(account._id), { requestedAmount: 5_000 }),
      ADMIN,
    );

    expect(result.exceedsAvailableProfit).toBe(true);
    const log = await AuditLog.findOne({ action: 'payouts.historical_recorded' });
    expect(log!.metadata.exceedsAvailableProfit).toBe(true);
  });

  it('audit-logs who recorded it, against which account, with the reference', async () => {
    const { account } = await seedFundedAccount();
    await PayoutService.recordHistoricalPayout(validInput(String(account._id)), ADMIN);

    const log = await AuditLog.findOne({ action: 'payouts.historical_recorded' });
    expect(log).not.toBeNull();
    expect(String(log!.actorId)).toBe(ADMIN.id);
    expect(log!.metadata.paymentReference).toBe('UTR-3832-JULY');
    expect(log!.metadata.accountNumber).toBe(account.accountNumber);
  });

  it('the resulting certificate is publishable, unlike a fabricated one', async () => {
    const { account } = await seedFundedAccount();
    const result = await PayoutService.recordHistoricalPayout(validInput(String(account._id)), ADMIN);

    const published = await CertificateService.setPublicListing(
      result.certificate!.certId,
      { publiclyListed: true, consentReference: 'signed consent form 9' },
      ADMIN,
    );
    expect(published.publiclyListed).toBe(true);

    const publicList = await CertificateService.listPublicPayoutCertificates();
    expect(publicList.some((c) => c.certId === result.certificate!.certId)).toBe(true);
  });

  it('appears in the public payouts ledger at the trader share', async () => {
    const { account } = await seedFundedAccount();
    await PayoutService.recordHistoricalPayout(validInput(String(account._id)), ADMIN);

    const ledger = await PayoutService.listPublic();
    const row = ledger.find((r) => r.accountSize === 10_000);
    expect(row).toBeDefined();
    expect(row!.amount).toBe(400);
    // Identity is masked in the anonymous ledger even though the
    // certificate carries the full name.
    expect(row!.initials).toBe('D. Shukla');
  });

  it('does not collide with the one-open-payout-per-account index', async () => {
    const { account } = await seedFundedAccount();
    await PayoutService.recordHistoricalPayout(validInput(String(account._id)), ADMIN);
    // A second, different historical transfer on the same account must be
    // recordable - 'paid' is terminal, so the open-request index is not in
    // play here.
    const second = await PayoutService.recordHistoricalPayout(
      validInput(String(account._id), { paymentReference: 'UTR-SECOND', requestedAmount: 100 }),
      ADMIN,
    );
    expect(second.payout.status).toBe('paid');
    expect(await Payout.countDocuments({ tradingAccountId: account._id })).toBe(2);
    expect(await PayoutCertificate.countDocuments({})).toBe(2);
  });
});
