export interface RuleSet {
  profitTargetPhase1: number;
  profitTargetPhase2?: number;
  dailyLossPercent: number;
  totalLossPercent: number;
  minTradingDays: number;
  consistencyRulePercent: number;
  newsTradingAllowed: boolean;
  newsBufferMinutes: number;
  weekendHoldingAllowed: boolean;
  maxPositions: number;
  maxLotSize: number;
  lotSizeConsistency: boolean;
  /** Minimum seconds a position must stay open before a manual close - absent on accounts provisioned before this rule existed. */
  minimumHoldingSeconds?: number;
  /** 'trailing' anchors the total-loss floor to the equity high-water mark; absent/'static' is the fixed floor below initial balance. */
  drawdownMode?: "static" | "trailing";
  /** Per-symbol aggregate open+pending lot caps, e.g. { XAUUSD: 2 }. */
  symbolMaxLots?: Record<string, number>;
  /** Cap on total open+pending lots across all symbols. */
  maxAggregateLots?: number;
  /** false = same-symbol opposite-direction positions are blocked on this account. */
  hedgingAllowed?: boolean;
}

export interface TradingAccount {
  _id: string;
  userId: string;
  accountNumber: string;
  tradingLogin: string;
  accountKind: "one_step" | "two_step" | "instant_funding" | "demo" | "live" | "sponsored";
  challengeType: "one_step" | "two_step" | "instant_funding";
  ruleSetKey: string;
  ruleSet: RuleSet;
  accountSize: number;
  initialBalance: number;
  balance: number;
  equity: number;
  leverage: number;
  profitSplit: number;
  phase: "phase_1" | "phase_2" | "funded";
  status: "pending" | "active" | "breached" | "passed" | "funded" | "suspended" | "frozen" | "closed";
  highestEquity: number;
  dayStartEquity: number;
  tradingDaysCount: number;
  scalingEnabled: boolean;
  scalingLevel: number;
  resetAllowed: boolean;
  resetsUsed: number;
  lossProtection: boolean;
  fastTrack: boolean;
  payoutEligible: boolean;
  breachReason?: string;
  adminNotes?: string;
  createdAt: string;
}

export interface Position {
  _id: string;
  tradingAccountId: string;
  symbol: string;
  side: "buy" | "sell";
  orderType: "market" | "limit" | "stop";
  status: "pending" | "open" | "closed" | "cancelled";
  lotSize: number;
  requestedPrice?: number;
  openPrice?: number;
  closePrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  trailingStopPips?: number;
  pnl: number;
  commission: number;
  swap: number;
  openedAt?: string;
  closedAt?: string;
  createdAt: string;
}

export interface Trade {
  _id: string;
  tradingAccountId: string;
  symbol: string;
  side: "buy" | "sell";
  action: "open" | "close" | "partial_close" | "modify" | "cancel" | "swap";
  lotSize: number;
  price: number;
  pnl: number;
  commission: number;
  swap: number;
  balanceAfter: number;
  equityAfter: number;
  createdAt: string;
}

export interface RuleViolation {
  _id: string;
  tradingAccountId: string;
  type: string;
  severity: "warning" | "breach";
  details: Record<string, unknown>;
  triggeredAt: string;
}

export interface Payout {
  _id: string;
  userId: string;
  tradingAccountId: string;
  requestedAmount: number;
  profitSplitPercent: number;
  traderShare: number;
  firmShare: number;
  equityAtRequest: number;
  status: "requested" | "under_review" | "approved" | "rejected" | "paid";
  payoutMethod?: "bank_transfer" | "crypto_wallet";
  payoutDestination?: string;
  createdAt: string;
}

export interface PayoutEligibility {
  eligible: boolean;
  blockedReason?: string | null;
  availableProfit: number;
  reservePercent: number;
  reserveAmount: number;
}

export interface Notification {
  _id: string;
  userId?: string;
  audience: "trader" | "admin";
  category: string;
  title: string;
  message: string;
  isRead: boolean;
  link?: string;
  createdAt: string;
}

export interface ContactMessage {
  _id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface Payment {
  _id: string;
  purpose: string;
  amount: number;
  currency: string;
  status: string;
  invoiceNumber: string;
  createdAt: string;
}

export interface ApiKeyRecord {
  _id: string;
  label: string;
  keyPrefix: string;
  lastUsedAt?: string;
  revokedAt?: string;
  createdAt: string;
  webhookUrl?: string;
}
