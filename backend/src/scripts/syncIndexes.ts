import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import { User } from '../models/User';
import { AdminUser } from '../models/AdminUser';
import { TradingAccount } from '../models/TradingAccount';
import { ChallengePlan } from '../models/ChallengePlan';
import { Payment } from '../models/Payment';
import { Payout } from '../models/Payout';
import { Trade } from '../models/Trade';
import { Position } from '../models/Position';
import { EquitySnapshot } from '../models/EquitySnapshot';
import { RuleViolation } from '../models/RuleViolation';
import { FraudSignal } from '../models/FraudSignal';
import { RiskScore } from '../models/RiskScore';
import { AuditLog } from '../models/AuditLog';
import { DeviceSession } from '../models/DeviceSession';
import { IpLog } from '../models/IpLog';
import { Notification } from '../models/Notification';
import { SystemSetting } from '../models/SystemSetting';
import { ApiKey } from '../models/ApiKey';
import { Coupon } from '../models/Coupon';
import { Referral } from '../models/Referral';
import { Certificate } from '../models/Certificate';
import { PayoutCertificate } from '../models/PayoutCertificate';
import { LedgerEntry } from '../models/LedgerEntry';
import { PhaseClearanceCertificate } from '../models/PhaseClearanceCertificate';
import { AccountRuleOverride } from '../models/AccountRuleOverride';
import { SupportTicket } from '../models/SupportTicket';
import { ContactMessage } from '../models/ContactMessage';
import { AdLead } from '../models/AdLead';
import { KycSubmission } from '../models/KycSubmission';

const ALL_MODELS = [
  User,
  AdminUser,
  TradingAccount,
  ChallengePlan,
  Payment,
  Payout,
  Trade,
  Position,
  EquitySnapshot,
  RuleViolation,
  FraudSignal,
  RiskScore,
  AuditLog,
  DeviceSession,
  IpLog,
  Notification,
  SystemSetting,
  ApiKey,
  Coupon,
  Referral,
  Certificate,
  PayoutCertificate,
  LedgerEntry,
  PhaseClearanceCertificate,
  AccountRuleOverride,
  SupportTicket,
  ContactMessage,
  AdLead,
  KycSubmission,
];

/**
 * Production runs with autoIndex disabled (see config/database.ts) so index
 * builds don't happen implicitly under load. The deploy runs the compiled
 * copy of this after each rollout, so it only ever adds: createIndexes builds
 * what's missing, where syncIndexes would also drop anything not in a schema.
 */
async function run() {
  await connectDatabase();

  for (const model of ALL_MODELS) {
    await model.createIndexes();
    logger.info({ model: model.modelName }, 'Indexes ensured');
  }

  await disconnectDatabase();
  process.exit(0);
}

run().catch((err) => {
  logger.error({ err }, 'Index sync failed');
  process.exit(1);
});
