import bcrypt from 'bcryptjs';
import { Types } from 'mongoose';
import { User, IUser } from '../../models/User';
import { TradingAccount, ITradingAccount, AccountKind, RuleSetKey } from '../../models/TradingAccount';
import { IRuleSet } from '../../models/TradingAccount';
import { AppError } from '../../common/errors/AppError';
import { Position } from '../../models/Position';
import { env } from '../../config/env';
import { generateAccountNumber, generateTradingLogin, generateSecurePassword } from '../../common/utils/generators';
import { buildRuleSet } from '../challenges/ruleSets';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { EmailService } from '../notifications/email.service';
import { renderAccountCredentialsEmail } from '../notifications/templates/accountCredentials.template';
import { buildRulesGuidePdf } from '../notifications/rulesGuide.pdf';
import { renderAccountStatusChangeEmail, AccountStatusEmailKind } from '../notifications/templates/accountStatusChange.template';
import { renderAccountAddonEmail } from '../notifications/templates/accountAddon.template';
import { AdminProvisionAccountInput, EDITABLE_ACCOUNT_FIELDS } from './accounts.validation';
import { dayKeyFromDate } from '../rule-engine/tradingDays.rules';
import { EquitySnapshot } from '../../models/EquitySnapshot';
import { AccountRuleOverride } from '../../models/AccountRuleOverride';
import { LedgerService } from '../ledger/ledger.service';
import { CertificateService } from '../certificates/certificate.service';
import { usdCompact, escapeRegex } from '../../common/utils/format';
import { notifyAdmins } from '../notifications/adminAlert';
import { forceCloseAllOpenPositions } from '../trading/closePositionCore';
import { logger } from '../../config/logger';

/** Each computation scans every funded account's full equity history, and any trader can request it, so it must not run per request. */
const RISK_LEADERBOARD_TTL_MS = 5 * 60 * 1000;
let riskLeaderboardCache: { rows: unknown; expiresAt: number } | null = null;

interface ProvisionResult {
  user: IUser;
  account: ITradingAccount;
  plainTradingPassword: string;
  plainDashboardPassword?: string;
}

function ruleSetOverridesFromInput(input: Partial<AdminProvisionAccountInput>): Partial<IRuleSet> {
  const overrides: Partial<IRuleSet> = {};
  if (input.profitTargetPhase1 !== undefined) overrides.profitTargetPhase1 = input.profitTargetPhase1;
  if (input.profitTargetPhase2 !== undefined) overrides.profitTargetPhase2 = input.profitTargetPhase2;
  if (input.dailyLossPercent !== undefined) overrides.dailyLossPercent = input.dailyLossPercent;
  if (input.totalLossPercent !== undefined) overrides.totalLossPercent = input.totalLossPercent;
  if (input.minTradingDays !== undefined) overrides.minTradingDays = input.minTradingDays;
  if (input.consistencyRulePercent !== undefined) overrides.consistencyRulePercent = input.consistencyRulePercent;
  if (input.newsTradingAllowed !== undefined) overrides.newsTradingAllowed = input.newsTradingAllowed;
  if (input.weekendHoldingAllowed !== undefined) overrides.weekendHoldingAllowed = input.weekendHoldingAllowed;
  if (input.maxPositions !== undefined) overrides.maxPositions = input.maxPositions;
  if (input.maxLotSize !== undefined) overrides.maxLotSize = input.maxLotSize;
  if (input.minimumHoldingSeconds !== undefined) overrides.minimumHoldingSeconds = input.minimumHoldingSeconds;
  if (input.drawdownMode !== undefined) overrides.drawdownMode = input.drawdownMode;
  if (input.symbolMaxLots !== undefined) overrides.symbolMaxLots = input.symbolMaxLots;
  if (input.maxAggregateLots !== undefined) overrides.maxAggregateLots = input.maxAggregateLots;
  if (input.hedgingAllowed !== undefined) overrides.hedgingAllowed = input.hedgingAllowed;
  return overrides;
}

async function findOrCreateTrader(input: {
  fullName: string;
  email: string;
  mobile?: string;
  country?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}): Promise<{ user: IUser; plainDashboardPassword?: string }> {
  const existing = await User.findOne({ email: input.email.toLowerCase() });
  if (existing) return { user: existing };

  const plainDashboardPassword = generateSecurePassword();
  const passwordHash = await bcrypt.hash(plainDashboardPassword, env.BCRYPT_SALT_ROUNDS);

  const user = await User.create({
    fullName: input.fullName,
    email: input.email.toLowerCase(),
    passwordHash,
    mobile: input.mobile,
    country: input.country,
    address: input.address,
    city: input.city,
    state: input.state,
    postalCode: input.postalCode,
    role: 'trader',
    mustResetPassword: true,
  });

  return { user, plainDashboardPassword };
}

async function createTradingAccountDoc(
  user: IUser,
  params: {
    accountKind: AccountKind;
    accountSize: number;
    ruleSetKey: RuleSetKey;
    ruleSet: IRuleSet;
    initialBalance: number;
    leverage: number;
    profitSplit: number;
    scalingEnabled: boolean;
    resetAllowed: boolean;
    lossProtection: boolean;
    fastTrack: boolean;
    isGift: boolean;
    clonedFromAccountId?: string;
    adminNotes?: string;
    createdByAdminId?: string;
    challengePlanId?: string;
    sourcePaymentId?: string;
    /** Present when this account is being provisioned as the NEXT STAGE of a passed account: starts at the lineage's phase rather than phase_1, carries lineage links, and leaves certificate issuance to the caller (the rule engine attaches the PDF to its own congratulations email). */
    successorOf?: { previousAccountId: Types.ObjectId; originAccountId: Types.ObjectId; phase: 'phase_2' | 'funded' };
  },
): Promise<{ account: ITradingAccount; plainTradingPassword: string }> {
  const plainTradingPassword = generateSecurePassword();
  const tradingPasswordHash = await bcrypt.hash(plainTradingPassword, env.BCRYPT_SALT_ROUNDS);

  const isFundedFromStart = params.successorOf
    ? params.successorOf.phase === 'funded'
    : ['instant_funding', 'demo', 'live', 'sponsored'].includes(params.accountKind);

  const account = await TradingAccount.create({
    userId: user._id,
    accountNumber: generateAccountNumber(),
    tradingLogin: generateTradingLogin(),
    tradingPasswordHash,
    accountKind: params.accountKind,
    // `challengeType`'s schema enum is only ['one_step', 'two_step',
    // 'instant_funding'] - `accountKind` has three more values ('demo',
    // 'live', 'sponsored') that aren't valid challengeTypes on their own.
    // The previous `|| 'two_step'` fallback never actually fired for those:
    // a non-empty string like 'live' is truthy, so it passed straight
    // through as challengeType:'live' and failed schema validation with a
    // Mongoose ValidationError the error handler doesn't special-case,
    // surfacing as a bare "Something went wrong" to the admin. Classify
    // explicitly instead of relying on truthiness.
    challengeType:
      params.accountKind === 'instant_funding' || params.accountKind === 'one_step' || params.accountKind === 'two_step'
        ? params.accountKind
        : 'two_step',
    challengePlanId: params.challengePlanId,
    sourcePaymentId: params.sourcePaymentId,
    ruleSetKey: params.ruleSetKey,
    ruleSet: params.ruleSet,
    accountSize: params.accountSize,
    initialBalance: params.initialBalance,
    balance: params.initialBalance,
    equity: params.initialBalance,
    leverage: params.leverage,
    profitSplit: params.profitSplit,
    phase: params.successorOf ? params.successorOf.phase : isFundedFromStart ? 'funded' : 'phase_1',
    status: 'active',
    highestEquity: params.initialBalance,
    dayStartEquity: params.initialBalance,
    dayStartDate: dayKeyFromDate(new Date()),
    phaseStartBalance: params.initialBalance,
    phaseStartedAt: new Date(),
    scalingEnabled: params.scalingEnabled,
    resetAllowed: params.resetAllowed,
    lossProtection: params.lossProtection,
    fastTrack: params.fastTrack,
    payoutEligible: isFundedFromStart,
    isGift: params.isGift,
    clonedFromAccountId: params.clonedFromAccountId,
    adminNotes: params.adminNotes,
    createdByAdminId: params.createdByAdminId,
    // Accounts that start out already funded (instant funding, demo/live/
    // sponsored) never pass through advanceAccountPhase, which is the only
    // other place these get initialized - without this, an instant-funding
    // account would never become scaling-eligible.
    ...(isFundedFromStart ? { scalingCycleStartAt: new Date(), scalingCycleStartBalance: params.initialBalance } : {}),
    ...(params.successorOf
      ? { previousAccountId: params.successorOf.previousAccountId, originAccountId: params.successorOf.originAccountId }
      : {}),
  });

  // Successor-funded accounts skip this: the rule engine issues the funded
  // certificate itself so it can attach the PDF to its congratulations
  // email (issueCertificateOnce is once-per-account - issuing here would
  // make the engine's call a no-op and silently drop the attachment).
  if (isFundedFromStart && !params.successorOf) await CertificateService.issueCertificateOnce(account);

  await LedgerService.record({
    tradingAccountId: account._id,
    type: 'INITIAL_BALANCE',
    amount: params.initialBalance,
    balanceAfter: params.initialBalance,
    description: `Account ${account.accountNumber} opened`,
  });

  return { account, plainTradingPassword };
}

async function sendCredentialsEmail(
  user: IUser,
  account: ITradingAccount,
  plainTradingPassword: string,
  plainDashboardPassword?: string,
  paymentInfo?: { invoiceNumber: string; amountUsd: number },
) {
  const html = renderAccountCredentialsEmail({
    fullName: user.fullName,
    email: user.email,
    dashboardPassword: plainDashboardPassword,
    accountNumber: account.accountNumber,
    tradingLogin: account.tradingLogin,
    tradingPassword: plainTradingPassword,
    accountSize: account.accountSize,
    accountKind: account.accountKind,
    leverage: account.leverage,
    profitTargetPhase1: account.ruleSet.profitTargetPhase1,
    profitTargetPhase2: account.ruleSet.profitTargetPhase2,
    dailyLossPercent: account.ruleSet.dailyLossPercent,
    totalLossPercent: account.ruleSet.totalLossPercent,
    minTradingDays: account.ruleSet.minTradingDays,
    invoiceNumber: paymentInfo?.invoiceNumber,
    amountPaidUsd: paymentInfo?.amountUsd,
  });

  const rulesGuidePdf = await buildRulesGuidePdf(account, user.fullName);

  await EmailService.send({
    to: user.email,
    subject: `Your FundedNest account ${account.accountNumber} is ready`,
    html,
    attachments: [
      {
        filename: `FundedNest-Rules-Guide-${account.accountNumber}.pdf`,
        contentBase64: rulesGuidePdf.toString('base64'),
        contentType: 'application/pdf',
      },
    ],
  });
}

export const AccountsService = {
  /** Admin manual provisioning - no payment required. */
  async provisionAccount(input: AdminProvisionAccountInput, adminId: string): Promise<ProvisionResult> {
    const { user, plainDashboardPassword } = await findOrCreateTrader(input);

    const ruleSet = buildRuleSet(input.ruleSetKey, input.accountKind, ruleSetOverridesFromInput(input));
    const initialBalance = input.initialBalance ?? Number(input.accountSize);

    const { account, plainTradingPassword } = await createTradingAccountDoc(user, {
      accountKind: input.accountKind,
      accountSize: Number(input.accountSize),
      ruleSetKey: input.ruleSetKey,
      ruleSet,
      initialBalance,
      leverage: input.leverage,
      profitSplit: input.profitSplit,
      scalingEnabled: input.scalingEnabled,
      resetAllowed: input.resetAllowed,
      lossProtection: input.lossProtection,
      fastTrack: input.fastTrack,
      isGift: input.isGift,
      adminNotes: input.adminNotes,
      createdByAdminId: adminId,
    });

    await sendCredentialsEmail(user, account, plainTradingPassword, plainDashboardPassword);

    await NotificationService.create({
      userId: String(user._id),
      audience: 'trader',
      category: 'account_created',
      title: 'New trading account created',
      message: `Account ${account.accountNumber} (${account.accountKind.replace(/_/g, ' ')}) has been created for you.`,
      link: `/dashboard/overview?account=${account._id}`,
    });

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'accounts.admin_provisioned',
      targetType: 'TradingAccount',
      targetId: String(account._id),
      metadata: { input, isGift: input.isGift },
    });

    return { user, account, plainTradingPassword, plainDashboardPassword };
  },

  /** Called only after a payment webhook has verified a successful charge. */
  async createAccountFromPayment(params: {
    userId: string;
    challengeType: AccountKind;
    accountSize: number;
    ruleSetKey: RuleSetKey;
    challengePlanId?: string;
    ruleSetOverrides?: Partial<IRuleSet>;
    payment?: { id?: string; invoiceNumber: string; amountUsd: number };
  }): Promise<ProvisionResult> {
    const user = await User.findById(params.userId);
    if (!user) throw AppError.notFound('User not found for account provisioning');

    const ruleSet = buildRuleSet(params.ruleSetKey, params.challengeType, params.ruleSetOverrides ?? {});

    const { account, plainTradingPassword } = await createTradingAccountDoc(user, {
      accountKind: params.challengeType,
      accountSize: params.accountSize,
      ruleSetKey: params.ruleSetKey,
      ruleSet,
      initialBalance: params.accountSize,
      leverage: 100,
      profitSplit: 80,
      scalingEnabled: true,
      resetAllowed: true,
      lossProtection: false,
      fastTrack: false,
      isGift: false,
      challengePlanId: params.challengePlanId,
      sourcePaymentId: params.payment?.id,
    });

    // The account exists and the customer has paid, so a mail or PDF failure
    // must not fail provisioning. The trading password exists only here, so
    // staff are told to reissue it.
    try {
      await sendCredentialsEmail(user, account, plainTradingPassword, undefined, params.payment);
    } catch (err) {
      logger.error({ err, accountId: String(account._id) }, 'Failed to send credentials email for a paid account');
      await notifyAdmins({
        title: 'Credentials email failed for a paid account',
        message: `Account ${account.accountNumber} was created but its credentials email failed - reissue the credentials to the trader.`,
        severity: 'high',
        link: '/admin/accounts',
      });
    }

    await NotificationService.create({
      userId: String(user._id),
      audience: 'trader',
      category: 'account_created',
      title: 'Payment confirmed — account ready',
      message: `Account ${account.accountNumber} has been created and is ready to trade.`,
      link: `/dashboard/overview?account=${account._id}`,
    });

    await AuditService.log({
      actorId: String(user._id),
      action: 'accounts.created_from_payment',
      targetType: 'TradingAccount',
      targetId: String(account._id),
      metadata: { accountSize: params.accountSize, challengeType: params.challengeType },
    });

    return { user, account, plainTradingPassword };
  },

  async giftAccount(input: AdminProvisionAccountInput, adminId: string): Promise<ProvisionResult> {
    return this.provisionAccount({ ...input, isGift: true }, adminId);
  },

  async cloneAccount(sourceAccountId: string, adminId: string, overrideEmail?: string): Promise<ProvisionResult> {
    const source = await TradingAccount.findById(sourceAccountId);
    if (!source) throw AppError.notFound('Source account not found');

    const sourceUser = await User.findById(source.userId);
    if (!sourceUser) throw AppError.notFound('Source account owner not found');

    const { user, plainDashboardPassword } = await findOrCreateTrader({
      fullName: sourceUser.fullName,
      email: overrideEmail ?? sourceUser.email,
      mobile: sourceUser.mobile,
      country: sourceUser.country,
    });

    const { account, plainTradingPassword } = await createTradingAccountDoc(user, {
      accountKind: source.accountKind,
      accountSize: source.accountSize,
      ruleSetKey: source.ruleSetKey,
      ruleSet: source.ruleSet,
      initialBalance: source.initialBalance,
      leverage: source.leverage,
      profitSplit: source.profitSplit,
      scalingEnabled: source.scalingEnabled,
      resetAllowed: source.resetAllowed,
      lossProtection: source.lossProtection,
      fastTrack: source.fastTrack,
      isGift: true,
      clonedFromAccountId: String(source._id),
      createdByAdminId: adminId,
    });

    await sendCredentialsEmail(user, account, plainTradingPassword, plainDashboardPassword);

    await NotificationService.create({
      userId: String(user._id),
      audience: 'trader',
      category: 'account_created',
      title: 'New trading account created',
      message: `Account ${account.accountNumber} has been created for you.`,
      link: `/dashboard/overview?account=${account._id}`,
    });

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'accounts.cloned',
      targetType: 'TradingAccount',
      targetId: String(account._id),
      metadata: { sourceAccountId },
    });

    return { user, account, plainTradingPassword, plainDashboardPassword };
  },

  /**
   * Fresh-account-per-phase lifecycle: locks a passing account read-only as
   * PASSED and provisions a brand-new account for the next stage - fresh
   * number, credentials, ledger, and history, starting at the nominal
   * account size (evaluation profits do NOT carry into the next stage's
   * balance). Returns null when another concurrent caller already claimed
   * the pass: the atomic active->passed flip with a successorAccountId
   * absence guard is the idempotency key, so duplicate evaluation events
   * can never mint two successor accounts.
   *
   * Resting pending orders on the old account are cancelled at claim time -
   * a read-only account must not have orders that could still fill.
   * Certificate issuance is deliberately left to the caller (rule engine)
   * so the PDFs can ride its congratulations email.
   */
  async provisionSuccessorAccount(
    accountId: string,
    targetPhase: 'phase_2' | 'funded',
  ): Promise<{ oldAccount: ITradingAccount; successor: ITradingAccount } | null> {
    const oldAccount = await TradingAccount.findOneAndUpdate(
      { _id: accountId, status: 'active', successorAccountId: { $exists: false } },
      { $set: { status: 'passed', passedAt: new Date(), payoutEligible: false } },
      { new: true },
    );
    if (!oldAccount) return null;

    await Position.updateMany({ tradingAccountId: oldAccount._id, status: 'pending' }, { $set: { status: 'cancelled' } });

    const user = await User.findById(oldAccount.userId);
    if (!user) throw AppError.internal(`User ${String(oldAccount.userId)} missing for account ${oldAccount.accountNumber}`);

    const { account: successor, plainTradingPassword } = await createTradingAccountDoc(user, {
      accountKind: oldAccount.accountKind,
      accountSize: oldAccount.accountSize,
      ruleSetKey: oldAccount.ruleSetKey,
      // The rule-set SNAPSHOT travels with the lineage: the successor
      // trades under exactly the terms purchased, not today's templates.
      ruleSet: oldAccount.ruleSet,
      initialBalance: oldAccount.accountSize,
      leverage: oldAccount.leverage,
      profitSplit: oldAccount.profitSplit,
      scalingEnabled: oldAccount.scalingEnabled,
      resetAllowed: oldAccount.resetAllowed,
      lossProtection: oldAccount.lossProtection,
      fastTrack: oldAccount.fastTrack,
      isGift: oldAccount.isGift,
      challengePlanId: oldAccount.challengePlanId ? String(oldAccount.challengePlanId) : undefined,
      successorOf: {
        previousAccountId: oldAccount._id,
        originAccountId: oldAccount.originAccountId ?? oldAccount._id,
        phase: targetPhase,
      },
    });

    await TradingAccount.updateOne({ _id: oldAccount._id }, { $set: { successorAccountId: successor._id } });

    await AuditService.log({
      actorId: String(oldAccount.userId),
      action: 'accounts.successor_provisioned',
      targetType: 'TradingAccount',
      targetId: String(successor._id),
      metadata: {
        fromAccount: oldAccount.accountNumber,
        fromAccountId: String(oldAccount._id),
        toAccount: successor.accountNumber,
        targetPhase,
      },
    });

    await sendCredentialsEmail(user, successor, plainTradingPassword);

    return { oldAccount, successor };
  },

  /**
   * Post-provision rule editing. The account's embedded `ruleSet` stays the
   * single value the engines read (no hot-path change), while every field
   * touched here also writes an immutable AccountRuleOverride recording
   * old -> new, who and why. Correcting a mistake means applying another
   * override, never editing history.
   *
   * Deliberately NOT a `.save()`: a targeted `$set` on the exact dotted
   * paths leaves every other field - including legacy-absent ones whose
   * absence IS their meaning - untouched, where a full-document save would
   * re-materialize schema defaults over them.
   */
  async updateAccountRules(
    accountId: string,
    changes: Record<string, unknown>,
    reason: string,
    adminId: string,
  ): Promise<{ account: ITradingAccount; applied: { rule: string; oldValue: unknown; newValue: unknown }[] }> {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw AppError.notFound('Account not found');

    const accountLevelFields = new Set(Object.keys(EDITABLE_ACCOUNT_FIELDS));
    const set: Record<string, unknown> = {};
    const applied: { rule: string; oldValue: unknown; newValue: unknown }[] = [];

    for (const [rule, newValue] of Object.entries(changes)) {
      const isAccountLevel = accountLevelFields.has(rule);
      const current = isAccountLevel
        ? (account as unknown as Record<string, unknown>)[rule]
        : (account.ruleSet as unknown as Record<string, unknown>)[rule];

      // Mongoose Maps (symbolMaxLots) don't compare by JSON identity, so
      // normalize before deciding whether anything actually changed - a
      // no-op edit must not pollute the override history.
      const currentComparable = current instanceof Map ? Object.fromEntries(current) : current;
      if (JSON.stringify(currentComparable) === JSON.stringify(newValue)) continue;

      set[isAccountLevel ? rule : `ruleSet.${rule}`] = newValue;
      applied.push({ rule, oldValue: currentComparable ?? null, newValue });
    }

    if (applied.length === 0) return { account, applied: [] };

    const updated = await TradingAccount.findByIdAndUpdate(accountId, { $set: set }, { new: true });
    if (!updated) throw AppError.notFound('Account not found');

    await AccountRuleOverride.insertMany(
      applied.map((a) => ({
        tradingAccountId: updated._id,
        rule: a.rule,
        oldValue: a.oldValue,
        newValue: a.newValue,
        reason,
        createdBy: adminId,
      })),
    );

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'accounts.rules_updated',
      targetType: 'TradingAccount',
      targetId: accountId,
      metadata: { reason, changes: applied },
    });

    // The trader is told their own account's terms changed - a silent
    // rule change on a live account is exactly the kind of thing that
    // destroys trust in a prop firm.
    await NotificationService.create({
      userId: String(updated.userId),
      audience: 'trader',
      category: 'account_adjustment',
      title: 'Your account rules were updated',
      message: `${applied.map((a) => a.rule).join(', ')} updated on ${updated.accountNumber}. Reason: ${reason}`,
      link: `/dashboard/rule-tracker?account=${updated._id}`,
    });

    return { account: updated, applied };
  },

  /**
   * Effective-rule resolution for the admin console: what the product
   * template says, what this account overrides, and what the engines
   * therefore actually enforce. Makes "why is this account behaving
   * differently" answerable without reading the database.
   */
  async getEffectiveRules(accountId: string) {
    const account = await TradingAccount.findById(accountId).lean();
    if (!account) throw AppError.notFound('Account not found');

    // The template this account WOULD get if provisioned today - the
    // comparison baseline, not something the account is bound by.
    const productRuleSet = buildRuleSet(account.ruleSetKey, account.accountKind) as unknown as Record<string, unknown>;
    const effectiveRuleSet = account.ruleSet as unknown as Record<string, unknown>;

    const overrides = await AccountRuleOverride.find({ tradingAccountId: accountId }).sort({ createdAt: -1 }).lean();
    const overriddenFields = new Set(overrides.map((o) => o.rule));

    const rules = Object.keys({ ...productRuleSet, ...effectiveRuleSet }).map((rule) => {
      const effectiveRaw = effectiveRuleSet[rule];
      const effective = effectiveRaw instanceof Map ? Object.fromEntries(effectiveRaw) : effectiveRaw;
      return {
        rule,
        productValue: productRuleSet[rule] ?? null,
        effectiveValue: effective ?? null,
        overridden: overriddenFields.has(rule),
        // Differs from the current template without an explicit override =
        // this account predates a template change and is legitimately
        // running its purchased terms.
        divergesFromProduct: JSON.stringify(productRuleSet[rule] ?? null) !== JSON.stringify(effective ?? null),
      };
    });

    return {
      accountNumber: account.accountNumber,
      ruleSetKey: account.ruleSetKey,
      accountKind: account.accountKind,
      accountLevel: { leverage: account.leverage, profitSplit: account.profitSplit },
      rules,
      overrides,
    };
  },

  async upgradeDowngradeAccount(accountId: string, newAccountSize: number, adminId: string) {
    const existing = await TradingAccount.findById(accountId).select('accountSize initialBalance scalingCycleStartBalance balance');
    if (!existing) throw AppError.notFound('Account not found');

    const ratio = newAccountSize / existing.accountSize;
    const capitalDelta = existing.initialBalance * (ratio - 1);

    // A flat capital delta, not a multiply: multiplying the balance would
    // scale the profit inside it too, and that profit is withdrawable. $inc
    // applies to whatever is in the DB at write time, so unlike a
    // load+mutate+save it can't clobber a concurrent balance $inc from a
    // trade closing (closePositionCore.ts) or an equity write from
    // recomputeEquity. The accountSize match in the filter is a CAS guard
    // against two concurrent resizes computing from the same stale read.
    const incUpdate: Record<string, number> = {
      initialBalance: capitalDelta,
      balance: capitalDelta,
      equity: capitalDelta,
      highestEquity: capitalDelta,
      dayStartEquity: capitalDelta,
      phaseStartBalance: capitalDelta,
    };
    if (existing.scalingCycleStartBalance !== undefined) {
      incUpdate.scalingCycleStartBalance = capitalDelta;
    }

    const account = await TradingAccount.findOneAndUpdate(
      { _id: accountId, accountSize: existing.accountSize },
      { $set: { accountSize: newAccountSize }, $inc: incUpdate },
      { new: true },
    );
    if (!account) throw AppError.conflict('Account was modified concurrently - please retry');

    // The ledger records the delta so derived balance still reconciles.
    await LedgerService.record({
      tradingAccountId: account._id,
      type: 'ACCOUNT_RESIZE',
      amount: account.balance - existing.balance,
      balanceAfter: account.balance,
      description: `Account resized to ${newAccountSize} (ratio ${ratio})`,
      createdBy: adminId,
    });

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'accounts.size_changed',
      targetType: 'TradingAccount',
      targetId: accountId,
      metadata: { newAccountSize, ratio },
    });

    return account;
  },

  /**
   * The ONLY sanctioned path for an admin to move an account's balance
   * directly. Atomic $inc (no read-modify-write clobbering a concurrent
   * trade settlement), equity moved in lockstep so drawdown/margin math
   * doesn't read a stale spread between the two, and an audit entry
   * recording amount/reason/before/after - which also makes the
   * reconciliation worker's balance-vs-trade-ledger check treat the drift
   * as explained rather than flagging it. The trader is notified: silent
   * balance changes are exactly what makes a platform feel fraudulent.
   */
  async adjustBalance(accountId: string, amount: number, reason: string, adminId: string): Promise<ITradingAccount> {
    const before = await TradingAccount.findById(accountId).select('balance accountNumber userId status');
    if (!before) throw AppError.notFound('Account not found');

    const account = await TradingAccount.findByIdAndUpdate(
      accountId,
      { $inc: { balance: amount, equity: amount } },
      { new: true },
    );
    if (!account) throw AppError.notFound('Account not found');

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'accounts.admin_adjustment',
      targetType: 'TradingAccount',
      targetId: accountId,
      metadata: { amount, reason, balanceBefore: before.balance, balanceAfter: account.balance },
    });

    await LedgerService.record({
      tradingAccountId: account._id,
      type: 'ADMIN_ADJUSTMENT',
      amount,
      balanceAfter: account.balance,
      description: reason,
      createdBy: adminId,
    });

    await NotificationService.create({
      userId: String(account.userId),
      audience: 'trader',
      category: 'account_adjustment',
      title: `Balance adjustment on ${account.accountNumber}`,
      message: `An administrative ${amount > 0 ? 'credit' : 'debit'} of ${usdCompact(Math.abs(amount))} was applied to your account. Reason: ${reason}`,
      link: `/dashboard?account=${account._id}`,
    });

    return account;
  },

  /** `adminId` is omitted for a system-triggered transition (e.g. auto-suspending an account on a Stripe chargeback) rather than an actual admin action - AuditService.log's actorId is optional for exactly this case. */
  async setAccountLifecycleStatus(
    accountId: string,
    status: 'suspended' | 'frozen' | 'active' | 'closed',
    adminId?: string,
    reason?: string,
  ) {
    // Deliberately an atomic $set/$unset (via findByIdAndUpdate) rather than
    // load+save: `.save()` re-validates the ENTIRE document against its
    // schema, so a legacy account with any pre-existing, unrelated data
    // issue (e.g. from an older provisioning path) would fail to suspend
    // with a confusing validation error that has nothing to do with the
    // status change itself. runValidators here only checks the paths
    // actually being written.
    const set: Record<string, unknown> = { status };
    if (status === 'suspended' || status === 'frozen') {
      if (reason !== undefined) set.adminNotes = reason;
    }
    const update: Record<string, unknown> = { $set: set };
    // An admin reactivating a breached account is explicitly clearing the
    // breach - leaving breachedAt/breachReason set would keep the account
    // in a contradictory "active but breached" state.
    if (status === 'active') {
      update.$unset = { breachedAt: '', breachReason: '' };
    }

    const account = await TradingAccount.findByIdAndUpdate(accountId, update, { new: true, runValidators: true, context: 'query' });
    if (!account) throw AppError.notFound('Account not found');

    await AuditService.log({
      actorId: adminId,
      actorRole: adminId ? 'admin' : 'system',
      action: `accounts.status_${status}`,
      targetType: 'TradingAccount',
      targetId: accountId,
      metadata: { reason },
    });

    await NotificationService.create({
      userId: String(account.userId),
      audience: 'trader',
      category: 'system',
      title: `Account ${status}`,
      message: `Your account ${account.accountNumber} has been ${status}${reason ? `: ${reason}` : ''}.`,
    });

    // This previously only created the in-app notification above - a
    // suspended/frozen/reactivated account is exactly the kind of thing a
    // trader needs to see even if they aren't actively watching the
    // notification bell, so it needs a real email like every other
    // account-status change already gets (breach, phase pass, funded).
    const emailKind: AccountStatusEmailKind | null = status === 'active' ? 'reactivated' : status;
    if (emailKind) {
      const user = await User.findById(account.userId).select('email fullName');
      if (user) {
        await EmailService.send({
          to: user.email,
          subject: `Account ${status} — ${account.accountNumber}`,
          html: renderAccountStatusChangeEmail(emailKind, {
            accountNumber: account.accountNumber,
            traderName: user.fullName?.split(' ')[0],
            sections: reason ? [{ label: 'REASON', tone: 'danger', body: reason }] : undefined,
          }),
        });
      }
    }

    return account;
  },

  async notifyAddonPurchased(account: ITradingAccount, kind: 'reset_purchased' | 'loss_protection_purchased' | 'fast_track_purchased', title: string, message: string) {
    await NotificationService.create({
      userId: String(account.userId),
      audience: 'trader',
      category: 'system',
      title,
      message,
    });
    const user = await User.findById(account.userId).select('email fullName');
    if (user) {
      await EmailService.send({
        to: user.email,
        subject: `${title} — ${account.accountNumber}`,
        html: renderAccountAddonEmail(kind, { accountNumber: account.accountNumber, traderName: user.fullName?.split(' ')[0] }),
      });
    }
  },

  /**
   * Suspends the whole purchase lineage, not just the account a payment
   * points at: that is the first account, and once it has passed the trader
   * is on its successor. Only accounts that can still act are touched, so a
   * repeat call for the same refund or dispute is a no-op. Returns how many
   * were suspended.
   */
  async suspendLineage(accountId: string, reason: string): Promise<number> {
    const start = await TradingAccount.findById(accountId).select('originAccountId');
    if (!start) throw AppError.notFound('Account not found');
    const originId = start.originAccountId ?? start._id;

    const live = await TradingAccount.find({
      $or: [{ _id: originId }, { originAccountId: originId }],
      status: { $in: ['active', 'frozen'] },
    }).select('_id');

    for (const account of live) {
      await this.setAccountLifecycleStatus(String(account._id), 'suspended', undefined, reason);
    }
    return live.length;
  },

  /** Why a reset can't be bought on this account, or null if it can. Checked at checkout, and again when applied because the account can change in between. */
  resetBlockedReason(account: Pick<ITradingAccount, 'status' | 'resetAllowed'>): string | null {
    if (!account.resetAllowed) return 'Resets are not allowed for this account';
    if (account.status !== 'breached' && account.status !== 'active') return `A ${account.status} account can't be reset`;
    return null;
  },

  async applyResetPurchase(accountId: string) {
    const current = await TradingAccount.findById(accountId);
    if (!current) throw AppError.notFound('Account not found');
    const blocked = this.resetBlockedReason(current);
    if (blocked) throw AppError.forbidden(blocked);

    // Old exposure must not carry into the fresh evaluation: leftover PnL
    // would land on the new balance and old orders could still fill.
    await Position.updateMany({ tradingAccountId: current._id, status: 'pending' }, { $set: { status: 'cancelled' } });
    await forceCloseAllOpenPositions(accountId, 'admin');
    if (await Position.exists({ tradingAccountId: current._id, status: 'open' })) {
      throw AppError.conflict('Account still has open positions that could not be closed');
    }

    // Reloaded: the closes above settled against the database copy.
    const account = await TradingAccount.findById(accountId);
    if (!account) throw AppError.notFound('Account not found');
    const balanceBefore = account.balance;

    account.balance = account.initialBalance;
    account.equity = account.initialBalance;
    account.highestEquity = account.initialBalance;
    account.dayStartEquity = account.initialBalance;
    account.phaseStartBalance = account.initialBalance;
    account.phaseStartedAt = new Date();
    account.dayStartDate = dayKeyFromDate(new Date());
    account.phase = 'phase_1';
    account.status = 'active';
    account.tradingDaysCount = 0;
    account.resetsUsed += 1;
    // A reset is a genuinely fresh evaluation - carrying the old breach
    // fields forward left an "active account with a breachReason", an
    // impossible-looking state that also poisoned anything reading those
    // fields for display or eligibility. Scaling/payout state resets for
    // the same reason: this account is back at phase_1, not funded.
    account.breachedAt = undefined;
    account.breachReason = undefined;
    account.passedAt = undefined;
    account.fundedAt = undefined;
    account.payoutEligible = false;
    account.scalingLevel = 0;
    account.scalingCycleStartAt = undefined;
    account.scalingCycleStartBalance = undefined;
    await account.save();

    if (account.balance !== balanceBefore) {
      await LedgerService.record({
        tradingAccountId: account._id,
        type: 'RESET',
        amount: account.balance - balanceBefore,
        balanceAfter: account.balance,
        description: `Account ${account.accountNumber} reset to its starting balance`,
      });
    }

    await AuditService.log({
      actorId: String(account.userId),
      action: 'accounts.reset_applied',
      targetType: 'TradingAccount',
      targetId: accountId,
      metadata: { resetsUsed: account.resetsUsed },
    });

    await this.notifyAddonPurchased(account, 'reset_purchased', 'Account reset', `Account ${account.accountNumber} has been reset and is back at Phase 1.`);

    return account;
  },

  async applyLossProtection(accountId: string) {
    const account = await TradingAccount.findByIdAndUpdate(accountId, { lossProtection: true }, { new: true });
    if (!account) throw AppError.notFound('Account not found');

    await AuditService.log({
      actorId: String(account.userId),
      action: 'accounts.loss_protection_applied',
      targetType: 'TradingAccount',
      targetId: accountId,
      metadata: {},
    });

    await this.notifyAddonPurchased(account, 'loss_protection_purchased', 'Loss protection added', `Loss protection is now active on account ${account.accountNumber}.`);

    return account;
  },

  async applyFastTrack(accountId: string) {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw AppError.notFound('Account not found');

    account.fastTrack = true;
    account.ruleSet.minTradingDays = Math.min(account.ruleSet.minTradingDays, 1);
    await account.save();

    await AuditService.log({
      actorId: String(account.userId),
      action: 'accounts.fast_track_applied',
      targetType: 'TradingAccount',
      targetId: accountId,
      metadata: {},
    });

    await this.notifyAddonPurchased(account, 'fast_track_purchased', 'Fast track added', `Fast track is now active on account ${account.accountNumber}.`);

    return account;
  },

  async loginAsTrader(adminId: string, traderUserId: string, reason: string) {
    const user = await User.findById(traderUserId);
    if (!user) throw AppError.notFound('Trader not found');

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'accounts.login_as_trader',
      targetType: 'User',
      targetId: traderUserId,
      metadata: { reason },
    });

    return user;
  },

  async bulkCreateFromCsv(rows: AdminProvisionAccountInput[], adminId: string) {
    const results: { email: string; success: boolean; error?: string; accountNumber?: string }[] = [];

    for (const row of rows) {
      try {
        const result = await this.provisionAccount(row, adminId);
        results.push({ email: row.email, success: true, accountNumber: result.account.accountNumber });
      } catch (err) {
        results.push({ email: row.email, success: false, error: (err as Error).message });
      }
    }

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'accounts.bulk_csv_import',
      targetType: 'TradingAccount',
      metadata: { total: rows.length, succeeded: results.filter((r) => r.success).length },
    });

    return results;
  },

  async getAccountById(accountId: string) {
    const account = await TradingAccount.findById(accountId);
    if (!account) throw AppError.notFound('Account not found');
    return account;
  },

  async listAccountsForUser(userId: string) {
    return TradingAccount.find({ userId }).sort({ createdAt: -1 });
  },

  async listAccountsForAdmin(filter: { status?: string; accountKind?: string; search?: string }, page: number, limit: number) {
    const query: Record<string, unknown> = {};
    if (filter.status) query.status = filter.status;
    if (filter.accountKind) query.accountKind = filter.accountKind;

    // A search term could be the account number itself, or the trader's own
    // name/email - the admin looking someone up rarely has the account
    // number memorized, only who the trader is. Matching users first and
    // OR-ing their ids alongside a direct accountNumber match covers both
    // without requiring two separate search flows.
    if (filter.search) {
      const matchingUsers = await User.find({
        $or: [{ fullName: { $regex: escapeRegex(filter.search), $options: 'i' } }, { email: { $regex: escapeRegex(filter.search), $options: 'i' } }],
      }).select('_id');
      query.$or = [
        { accountNumber: { $regex: escapeRegex(filter.search), $options: 'i' } },
        { userId: { $in: matchingUsers.map((u) => u._id) } },
      ];
    }

    const [items, total] = await Promise.all([
      TradingAccount.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('userId', 'fullName email'),
      TradingAccount.countDocuments(query),
    ]);

    return { items, total };
  },

  async deleteAccount(accountId: string, adminId: string) {
    const account = await TradingAccount.findByIdAndUpdate(accountId, { status: 'closed' }, { new: true });
    if (!account) throw AppError.notFound('Account not found');

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'accounts.deleted',
      targetType: 'TradingAccount',
      targetId: accountId,
      metadata: {},
    });

    return account;
  },

  /** Public-within-auth leaderboard: top funded accounts ranked by profit percentage. */
  async getLeaderboard(limit = 20) {
    const accounts = await TradingAccount.find({ phase: 'funded', status: { $in: ['active', 'funded'] } })
      .populate('userId', 'fullName')
      .lean();

    return accounts
      .map((a) => ({
        accountNumber: a.accountNumber,
        traderName: (a.userId as unknown as { fullName?: string })?.fullName ?? 'Trader',
        accountSize: a.accountSize,
        profitPercent: ((a.equity - a.initialBalance) / a.initialBalance) * 100,
      }))
      .sort((a, b) => b.profitPercent - a.profitPercent)
      .slice(0, limit);
  },

  /**
   * Ranks by return minus max drawdown instead of raw return, so an account
   * that grew steadily outranks one that risked everything and got lucky -
   * the same headline profit percentage can come from either, and only the
   * equity curve tells them apart. Explainable on purpose (shown to traders
   * as "Return minus your worst drawdown"), not a black-box score.
   */
  async getRiskAdjustedLeaderboard() {
    if (riskLeaderboardCache && Date.now() < riskLeaderboardCache.expiresAt) return riskLeaderboardCache.rows;
    const rows = await this.computeRiskAdjustedLeaderboard();
    riskLeaderboardCache = { rows, expiresAt: Date.now() + RISK_LEADERBOARD_TTL_MS };
    return rows;
  },

  async computeRiskAdjustedLeaderboard(limit = 20) {
    const accounts = await TradingAccount.find({ phase: 'funded', status: { $in: ['active', 'funded'] } })
      .populate('userId', 'fullName')
      .lean();

    const scored = await Promise.all(
      accounts.map(async (a) => {
        const snapshots = await EquitySnapshot.find({ tradingAccountId: a._id }).sort({ createdAt: 1 }).select('equity').lean();

        // Running peak-to-trough scan - the largest equity decline observed
        // anywhere in the account's history, not just its current position.
        let peak = a.initialBalance;
        let maxDrawdownPercent = 0;
        for (const snapshot of snapshots) {
          peak = Math.max(peak, snapshot.equity);
          maxDrawdownPercent = Math.max(maxDrawdownPercent, ((peak - snapshot.equity) / peak) * 100);
        }

        const returnPercent = ((a.equity - a.initialBalance) / a.initialBalance) * 100;

        return {
          accountNumber: a.accountNumber,
          traderName: (a.userId as unknown as { fullName?: string })?.fullName ?? 'Trader',
          accountSize: a.accountSize,
          returnPercent,
          maxDrawdownPercent,
          score: returnPercent - maxDrawdownPercent,
        };
      }),
    );

    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  },

  /** Admin overview KPIs: account status breakdown + distinct active traders. */
  async getAdminOverviewStats() {
    const [statusCounts, activeTraderIds, fundedAccountCount] = await Promise.all([
      TradingAccount.aggregate<{ _id: string; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      TradingAccount.distinct('userId', { status: 'active' }),
      TradingAccount.countDocuments({ phase: 'funded' }),
    ]);

    const countByStatus = Object.fromEntries(statusCounts.map((s) => [s._id, s.count]));

    return {
      activeTraders: activeTraderIds.length,
      // 'active' status includes funded accounts (funded is tracked via `phase`, not `status`) - shown separately below.
      activeAccounts: countByStatus.active ?? 0,
      passedAccounts: countByStatus.passed ?? 0,
      breachedAccounts: countByStatus.breached ?? 0,
      fundedAccounts: fundedAccountCount,
      suspendedAccounts: countByStatus.suspended ?? 0,
      totalAccounts: statusCounts.reduce((sum, s) => sum + s.count, 0),
    };
  },

  /** Admin analytics: pass/breach rate and average profit across closed-out evaluations. */
  async getAnalytics() {
    const accounts = await TradingAccount.find({ $or: [{ status: { $in: ['passed', 'breached'] } }, { phase: 'funded' }] })
      .select('status phase equity initialBalance accountKind createdAt')
      .lean();

    const passed = accounts.filter((a) => a.status === 'passed' || a.phase === 'funded').length;
    const breached = accounts.filter((a) => a.status === 'breached').length;
    const total = passed + breached;

    const avgProfitPercent =
      accounts.length > 0
        ? accounts.reduce((sum, a) => sum + ((a.equity - a.initialBalance) / a.initialBalance) * 100, 0) / accounts.length
        : 0;

    const byAccountKind = accounts.reduce<Record<string, number>>((acc, a) => {
      acc[a.accountKind] = (acc[a.accountKind] ?? 0) + 1;
      return acc;
    }, {});

    return {
      passRate: total > 0 ? (passed / total) * 100 : 0,
      breachRate: total > 0 ? (breached / total) * 100 : 0,
      avgProfitPercent,
      byAccountKind,
      totalEvaluated: total,
    };
  },
};
