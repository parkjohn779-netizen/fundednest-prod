import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { startTestDb, stopTestDb, clearTestDb } from './testDb';
import { TradingAccount } from '../../src/models/TradingAccount';
import { PhaseClearanceCertificate } from '../../src/models/PhaseClearanceCertificate';
import { Certificate } from '../../src/models/Certificate';
import { AuditLog } from '../../src/models/AuditLog';
import { User } from '../../src/models/User';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { RuleEngineService } from '../../src/modules/rule-engine/ruleEngine.service';

async function seedUser(overrides: Record<string, unknown> = {}) {
  return User.create({
    fullName: 'Blocked Trader',
    email: `blocked-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: 'hash',
    role: 'trader',
    isEmailVerified: true,
    ...overrides,
  });
}

async function seedAccount(userId: unknown, overrides: Record<string, unknown> = {}) {
  return TradingAccount.create({
    userId,
    accountNumber: `FN-BLOCKED-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    tradingLogin: `blocked-login-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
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
    phase: 'phase_1',
    status: 'active',
    ...overrides,
  });
}

describe('RuleEngineService.adminForceAdvancePhase', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('advances phase_1 -> phase_2 and issues a Phase 1 Clearance certificate even though the profit target was never actually reached', async () => {
    const user = await seedUser();
    const admin = await seedUser({ role: 'admin', email: `admin-${Date.now()}@example.com` });
    // balance === phaseStartBalance: 0% profit, nowhere near the 8% target -
    // this could only advance via the override, not a real evaluation pass.
    const account = await seedAccount(user._id);

    const result = await RuleEngineService.adminForceAdvancePhase(String(account._id), String(admin._id), 'Stuck on a technicality, waived by support');

    expect(result.phase).toBe('phase_2');

    const cert = await PhaseClearanceCertificate.findOne({ accountId: account._id, phaseLabel: 'Phase 1 Clearance' });
    expect(cert).not.toBeNull();

    const auditEntry = await AuditLog.findOne({ action: 'rule_engine.admin_forced_phase_advance', targetId: String(account._id) });
    expect(auditEntry).not.toBeNull();
    expect(auditEntry!.metadata?.reason).toBe('Stuck on a technicality, waived by support');
  });

  it('advances phase_2 -> funded and issues both a Phase 2 Clearance and a Funded certificate', async () => {
    const user = await seedUser();
    const admin = await seedUser({ role: 'admin', email: `admin-${Date.now()}@example.com` });
    const account = await seedAccount(user._id, { phase: 'phase_2' });

    const result = await RuleEngineService.adminForceAdvancePhase(String(account._id), String(admin._id), 'Consistency rule blocked a genuinely profitable trader');

    // Fresh-account lifecycle: the returned account is a brand-new funded
    // SUCCESSOR, the original is locked read-only as passed.
    expect(result.phase).toBe('funded');
    expect(result.payoutEligible).toBe(true);
    expect(String(result._id)).not.toBe(String(account._id));
    expect(result.accountNumber).not.toBe(account.accountNumber);
    expect(String(result.previousAccountId)).toBe(String(account._id));
    expect(result.balance).toBe(account.accountSize);

    const locked = await TradingAccount.findById(account._id);
    expect(locked!.status).toBe('passed');
    expect(String(locked!.successorAccountId)).toBe(String(result._id));

    // The phase clearance is the OLD account's achievement; the funded
    // certificate belongs to the new funded account.
    const phase2Cert = await PhaseClearanceCertificate.findOne({ accountId: account._id, phaseLabel: 'Phase 2 Clearance' });
    expect(phase2Cert).not.toBeNull();

    const fundedCert = await Certificate.findOne({ accountId: result._id });
    expect(fundedCert).not.toBeNull();
  });

  it('refuses to advance an account that is not active', async () => {
    const user = await seedUser();
    const admin = await seedUser({ role: 'admin', email: `admin-${Date.now()}@example.com` });
    const account = await seedAccount(user._id, { status: 'breached' });

    await expect(RuleEngineService.adminForceAdvancePhase(String(account._id), String(admin._id), 'reason')).rejects.toThrow();
  });

  it('refuses to advance an account that is already funded', async () => {
    const user = await seedUser();
    const admin = await seedUser({ role: 'admin', email: `admin-${Date.now()}@example.com` });
    const account = await seedAccount(user._id, { phase: 'funded' });

    await expect(RuleEngineService.adminForceAdvancePhase(String(account._id), String(admin._id), 'reason')).rejects.toThrow();
  });
});
