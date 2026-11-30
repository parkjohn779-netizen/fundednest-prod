export interface DrawdownCheck {
  breached: boolean;
  usedPercent: number;
  limitPercent: number;
  thresholdEquity: number;
}

export interface ProfitTargetCheck {
  reached: boolean;
  currentProfitPercent: number;
  targetPercent: number;
}

export interface ConsistencyCheck {
  violated: boolean;
  bestDayShare: number;
  limitPercent: number;
}

export interface RuleStatus {
  dailyLoss: DrawdownCheck;
  totalLoss: DrawdownCheck;
  profitTarget: ProfitTargetCheck;
  consistency: ConsistencyCheck;
  tradingDays: { completed: number; required: number };
  phase: "phase_1" | "phase_2" | "funded";
  status: string;
  payoutEligible: boolean;
}

export interface EquitySnapshotPoint {
  _id: string;
  createdAt: string;
  equity: number;
  balance: number;
  floatingPnl: number;
}
