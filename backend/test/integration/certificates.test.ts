import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { PhaseClearanceCertificate } from '../../src/models/PhaseClearanceCertificate';
import { PayoutCertificate } from '../../src/models/PayoutCertificate';
import { Certificate } from '../../src/models/Certificate';
import { Payout } from '../../src/models/Payout';
import { User } from '../../src/models/User';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { CertificateService } from '../../src/modules/certificates/certificate.service';
import { PayoutService } from '../../src/modules/payouts/payout.service';

async function seedUser(overrides: Record<string, unknown> = {}) {
  return User.create({
    fullName: 'Cert Trader',
    email: `cert-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
    isEmailVerified: true,
    ...overrides,
  });
}

async function seedAccount(userId: unknown, overrides: Record<string, unknown> = {}) {
  return TradingAccount.create({
    userId,
    accountNumber: `FN-CERT-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `cert-login-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingPasswordHash: 'hash',
    accountKind: 'two_step',
    challengeType: 'two_step',
    ruleSetKey: 'standard',
    ruleSet: buildRuleSet('standard', 'two_step'),
    accountSize: 10000,
    initialBalance: 10000,
    balance: 10000,
    equity: 10000,
    highestEquity: 10000,
    dayStartEquity: 10000,
    dayStartDate: new Date().toISOString().slice(0, 10),
    phaseStartBalance: 10000,
    phase: 'phase_2',
    status: 'active',
    payoutEligible: true,
    profitSplit: 80,
    ...overrides,
  });
}

describe('CertificateService.issuePhaseClearanceCertificate', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });

  it('issues a certificate with the account\'s actual rule values', async () => {
    const user = await seedUser({ fullName: 'Jane Trader' });
    const account = await seedAccount(user._id);

    const cert = await CertificateService.issuePhaseClearanceCertificate(account, 'Phase 1 Clearance', account.ruleSet.profitTargetPhase1);

    expect(cert).not.toBeNull();
    expect(cert!.traderDisplayName).toBe('Jane T.');
    expect(cert!.phaseLabel).toBe('Phase 1 Clearance');
    expect(cert!.accountSize).toBe(10000);
    expect(cert!.profitTargetPercent).toBe(account.ruleSet.profitTargetPhase1);
    expect(cert!.dailyLossPercent).toBe(account.ruleSet.dailyLossPercent);
    expect(cert!.certId).toMatch(/^FN-PC-\d{4}-[0-9A-F]{12}$/);
  });

  it('is idempotent per (accountId, phaseLabel) - a second call returns the same certificate', async () => {
    const user = await seedUser();
    const account = await seedAccount(user._id);

    const first = await CertificateService.issuePhaseClearanceCertificate(account, 'Phase 1 Clearance', account.ruleSet.profitTargetPhase1);
    const second = await CertificateService.issuePhaseClearanceCertificate(account, 'Phase 1 Clearance', account.ruleSet.profitTargetPhase1);

    expect(String(second!._id)).toBe(String(first!._id));
    expect(await PhaseClearanceCertificate.countDocuments({ accountId: account._id })).toBe(1);
  });

  it('allows a distinct certificate for a different phase on the same account', async () => {
    const user = await seedUser();
    const account = await seedAccount(user._id);

    await CertificateService.issuePhaseClearanceCertificate(account, 'Phase 1 Clearance', account.ruleSet.profitTargetPhase1);
    await CertificateService.issuePhaseClearanceCertificate(account, 'Phase 2 Clearance', account.ruleSet.profitTargetPhase2 ?? 0);

    expect(await PhaseClearanceCertificate.countDocuments({ accountId: account._id })).toBe(2);
  });

  it('is verifiable via CertificateService.verify', async () => {
    const user = await seedUser();
    const account = await seedAccount(user._id);
    const cert = await CertificateService.issuePhaseClearanceCertificate(account, 'Phase 1 Clearance', account.ruleSet.profitTargetPhase1);

    const result = await CertificateService.verify(cert!.certId);
    expect(result).toMatchObject({ type: 'phase_clearance', certId: cert!.certId, phaseLabel: 'Phase 1 Clearance' });
  });
});

describe('CertificateService.issuePayoutCertificate', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });

  async function seedApprovedPayout() {
    const user = await seedUser({ fullName: 'Rohit Sharma', country: 'India' });
    const account = await seedAccount(user._id, { phase: 'funded', balance: 10800, equity: 10800, highestEquity: 10800 });
    const payout = await Payout.create({
      userId: user._id,
      tradingAccountId: account._id,
      requestedAmount: 200,
      profitSplitPercent: 80,
      traderShare: 200,
      firmShare: 50,
      equityAtRequest: 10800,
      status: 'approved',
      payoutMethod: 'bank_transfer',
      payoutDestination: 'acct-123',
    });
    return { user, account, payout };
  }

  it('issues a real payout certificate defaulted to not publicly listed', async () => {
    const { user, account, payout } = await seedApprovedPayout();

    const cert = await CertificateService.issuePayoutCertificate(payout, account, { fullName: user.fullName, country: user.country });

    expect(cert).not.toBeNull();
    expect(cert!.traderName).toBe('Rohit Sharma');
    expect(cert!.country).toBe('India');
    expect(cert!.payoutAmount).toBe(200);
    expect(cert!.publiclyListed).toBe(false);
    expect(cert!.certId).toMatch(/^FN-PAY-\d{4}-[0-9A-F]{12}$/);
  });

  it('is idempotent per payoutId', async () => {
    const { user, account, payout } = await seedApprovedPayout();

    const first = await CertificateService.issuePayoutCertificate(payout, account, { fullName: user.fullName, country: user.country });
    const second = await CertificateService.issuePayoutCertificate(payout, account, { fullName: user.fullName, country: user.country });

    expect(String(second!._id)).toBe(String(first!._id));
    expect(await PayoutCertificate.countDocuments({ payoutId: payout._id })).toBe(1);
  });

  it('does not appear in the public listing (privacy default)', async () => {
    const { user, account, payout } = await seedApprovedPayout();
    await CertificateService.issuePayoutCertificate(payout, account, { fullName: user.fullName, country: user.country });

    const publicList = await CertificateService.listPublicPayoutCertificates();
    expect(publicList.find((c) => c.payoutId?.toString() === String(payout._id))).toBeUndefined();
  });

  // Policy INVERSION, deliberate (2026-08-14 trust audit): a batch of
  // fabricated "showcase" certificates with invented trader names and no
  // payout behind them was seeded into production and served as
  // independently-verifiable proof - the single worst trust signal a
  // platform whose pitch is checkable proof can emit. Certificates without
  // a real payoutId are now structurally excluded from BOTH the public
  // listing and the /verify lookup, regardless of publiclyListed.
  it('a certificate with no payoutId behind it is neither publicly listed nor verifiable', async () => {
    await PayoutCertificate.create({
      certId: 'FN-SEED-0001',
      traderName: 'Seed Trader',
      country: 'Germany',
      accountSize: 50000,
      payoutAmount: 4000,
      currency: 'USD',
      payoutDate: new Date(),
      profitSplit: 80,
      paymentMethod: 'Bank Transfer',
      status: 'paid',
    });

    const publicList = await CertificateService.listPublicPayoutCertificates();
    expect(publicList.some((c) => c.certId === 'FN-SEED-0001')).toBe(false);

    const verified = await CertificateService.verify('FN-SEED-0001');
    expect(verified).toBeNull();
  });

  // The other half of that inversion. Making fabricated certificates
  // unsurfaceable was right, but publiclyListed defaulted to false with NO
  // code path anywhere able to set it true - so REAL payouts were equally
  // unsurfaceable and the public showcase was guaranteed to stay empty
  // forever. These cover the control that fixes that without reopening the
  // door to invented proof.
  describe('publishing a real payout certificate to the public showcase', () => {
    const admin = { id: '6a54ba88a276ea4f9d966107', role: 'admin' };

    it('publishes a real certificate only with a consent reference, and records who did it', async () => {
      const { user, account, payout } = await seedApprovedPayout();
      const cert = await CertificateService.issuePayoutCertificate(payout, account, { fullName: user.fullName, country: user.country });

      await expect(
        CertificateService.setPublicListing(cert!.certId, { publiclyListed: true }, admin),
      ).rejects.toThrow(/consent reference/i);

      const published = await CertificateService.setPublicListing(
        cert!.certId,
        { publiclyListed: true, consentReference: 'support ticket #4471' },
        admin,
      );

      expect(published.publiclyListed).toBe(true);
      expect(published.consentReference).toBe('support ticket #4471');
      expect(published.listedAt).toBeInstanceOf(Date);
      expect(String(published.listedBy)).toBe(admin.id);

      const publicList = await CertificateService.listPublicPayoutCertificates();
      expect(publicList.some((c) => c.certId === cert!.certId)).toBe(true);
    });

    it('refuses to publish a certificate with no payout behind it', async () => {
      await PayoutCertificate.create({
        certId: 'FN-SEED-0002',
        traderName: 'Invented Trader',
        country: 'Germany',
        accountSize: 50000,
        payoutAmount: 4000,
        currency: 'USD',
        payoutDate: new Date(),
        profitSplit: 80,
        paymentMethod: 'Bank Transfer',
        status: 'paid',
      });

      await expect(
        CertificateService.setPublicListing('FN-SEED-0002', { publiclyListed: true, consentReference: 'anything' }, admin),
      ).rejects.toThrow(/not backed by a real payout/i);

      const publicList = await CertificateService.listPublicPayoutCertificates();
      expect(publicList.some((c) => c.certId === 'FN-SEED-0002')).toBe(false);
    });

    it('withdrawing keeps the consent trail so the decision stays answerable', async () => {
      const { user, account, payout } = await seedApprovedPayout();
      const cert = await CertificateService.issuePayoutCertificate(payout, account, { fullName: user.fullName, country: user.country });

      await CertificateService.setPublicListing(cert!.certId, { publiclyListed: true, consentReference: 'signed form 12' }, admin);
      const withdrawn = await CertificateService.setPublicListing(cert!.certId, { publiclyListed: false }, admin);

      expect(withdrawn.publiclyListed).toBe(false);
      expect(withdrawn.consentReference).toBe('signed form 12');
      expect(String(withdrawn.listedBy)).toBe(admin.id);

      const publicList = await CertificateService.listPublicPayoutCertificates();
      expect(publicList.some((c) => c.certId === cert!.certId)).toBe(false);
    });

    it('the admin working list excludes certificates that could never be published', async () => {
      const { user, account, payout } = await seedApprovedPayout();
      const cert = await CertificateService.issuePayoutCertificate(payout, account, { fullName: user.fullName, country: user.country });
      await PayoutCertificate.create({
        certId: 'FN-SEED-0003',
        traderName: 'Invented Trader',
        country: 'Germany',
        accountSize: 50000,
        payoutAmount: 4000,
        currency: 'USD',
        payoutDate: new Date(),
        profitSplit: 80,
        paymentMethod: 'Bank Transfer',
        status: 'paid',
      });

      const list = await CertificateService.adminListPayoutCertificates();
      expect(list.some((c) => c.certId === cert!.certId)).toBe(true);
      expect(list.some((c) => c.certId === 'FN-SEED-0003')).toBe(false);
    });
  });
});

describe('PayoutService.markPaid issues a real payout certificate end-to-end', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });

  it('creates a linked PayoutCertificate when a payout is marked paid', async () => {
    const user = await seedUser({ fullName: 'Amara Okafor', country: 'Nigeria' });
    const admin = await seedUser({ role: 'admin', email: `admin-${Date.now()}@example.com` });
    const account = await seedAccount(user._id, { phase: 'funded', balance: 10800, equity: 10800, highestEquity: 10800 });
    const payout = await Payout.create({
      userId: user._id,
      tradingAccountId: account._id,
      requestedAmount: 200,
      profitSplitPercent: 80,
      traderShare: 200,
      firmShare: 50,
      equityAtRequest: 10800,
      status: 'approved',
      payoutMethod: 'crypto_wallet',
      payoutDestination: '0xabc',
    });

    await PayoutService.markPaid(String(payout._id), String(admin._id));

    const cert = await PayoutCertificate.findOne({ payoutId: payout._id });
    expect(cert).not.toBeNull();
    expect(cert!.traderName).toBe('Amara Okafor');
    expect(cert!.payoutAmount).toBe(200);
    expect(cert!.publiclyListed).toBe(false);
  });
});

describe('RuleEngineService issues a PhaseClearanceCertificate on phase_1 -> phase_2', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });

  it('creates a PhaseClearanceCertificate and does not touch the funded-only Certificate model', async () => {
    const user = await seedUser({ fullName: 'Test Advance' });
    // minTradingDays 0 so the advance path is reachable without seeding
    // days of trades - matches the pattern in ruleEngineRaces.test.ts.
    // 8% phase-1 target on a 10,000 phaseStartBalance is 10,800.
    const account = await seedAccount(user._id, {
      phase: 'phase_1',
      phaseStartBalance: 10000,
      ruleSet: buildRuleSet('standard', 'two_step', { minTradingDays: 0 }),
      balance: 10900,
      equity: 10900,
      highestEquity: 10900,
    });

    const { RuleEngineService } = await import('../../src/modules/rule-engine/ruleEngine.service');
    await RuleEngineService.evaluateAccount(String(account._id));

    // Fresh-account lifecycle: the passing account locks as 'passed' and a
    // new phase_2 successor is provisioned at the nominal size.
    const updated = await TradingAccount.findById(account._id);
    expect(updated!.status).toBe('passed');
    const successor = await TradingAccount.findById(updated!.successorAccountId);
    expect(successor!.phase).toBe('phase_2');
    expect(successor!.balance).toBe(successor!.accountSize);

    const phaseCert = await PhaseClearanceCertificate.findOne({ accountId: account._id });
    expect(phaseCert).not.toBeNull();
    expect(phaseCert!.phaseLabel).toBe('Phase 1 Clearance');

    expect(await Certificate.countDocuments({ accountId: account._id })).toBe(0);
    expect(await Certificate.countDocuments({ accountId: successor!._id })).toBe(0);
  });

  it('issues both a Phase 2 Clearance certificate and a Funded certificate when a two_step account clears phase_2', async () => {
    const user = await seedUser({ fullName: 'Test Funded' });
    // 5% phase-2 target on a 10,000 phaseStartBalance is 10,500.
    const account = await seedAccount(user._id, {
      phase: 'phase_2',
      phaseStartBalance: 10000,
      ruleSet: buildRuleSet('standard', 'two_step', { minTradingDays: 0 }),
      balance: 10600,
      equity: 10600,
      highestEquity: 10600,
    });

    const { RuleEngineService } = await import('../../src/modules/rule-engine/ruleEngine.service');
    await RuleEngineService.evaluateAccount(String(account._id));

    // The passing phase_2 account locks as 'passed'; the funded successor
    // carries the funded certificate while the clearance stays on the old.
    const updated = await TradingAccount.findById(account._id);
    expect(updated!.status).toBe('passed');
    const successor = await TradingAccount.findById(updated!.successorAccountId);
    expect(successor!.phase).toBe('funded');
    expect(successor!.payoutEligible).toBe(true);

    const phase2Cert = await PhaseClearanceCertificate.findOne({ accountId: account._id, phaseLabel: 'Phase 2 Clearance' });
    expect(phase2Cert).not.toBeNull();
    expect(phase2Cert!.profitTargetPercent).toBe(account.ruleSet.profitTargetPhase2);

    const fundedCert = await Certificate.findOne({ accountId: successor!._id });
    expect(fundedCert).not.toBeNull();
  });

  it('does not issue a Phase 2 Clearance certificate for a one_step account (it has no phase_2)', async () => {
    const user = await seedUser({ fullName: 'Test OneStep' });
    const account = await seedAccount(user._id, {
      challengeType: 'one_step',
      phase: 'phase_1',
      phaseStartBalance: 10000,
      ruleSet: buildRuleSet('standard', 'one_step', { minTradingDays: 0 }),
      balance: 11000,
      equity: 11000,
      highestEquity: 11000,
    });

    const { RuleEngineService } = await import('../../src/modules/rule-engine/ruleEngine.service');
    await RuleEngineService.evaluateAccount(String(account._id));

    // one_step passes straight to a funded successor - no phase clearance
    // anywhere in the lineage, funded certificate on the successor only.
    const updated = await TradingAccount.findById(account._id);
    expect(updated!.status).toBe('passed');
    const successor = await TradingAccount.findById(updated!.successorAccountId);
    expect(successor!.phase).toBe('funded');

    expect(await PhaseClearanceCertificate.countDocuments({ accountId: account._id })).toBe(0);
    expect(await Certificate.countDocuments({ accountId: account._id })).toBe(0);
    expect(await Certificate.countDocuments({ accountId: successor!._id })).toBe(1);
  });
});
