import { IRuleSet } from '../../models/TradingAccount';
import { ViolationType } from '../../models/RuleViolation';

export interface RuleCheckContext {
  accountId: string;
  ruleSet: IRuleSet;
  initialBalance: number;
  balance: number;
  equity: number;
  highestEquity: number;
  dayStartEquity: number;
  phase: 'phase_1' | 'phase_2' | 'funded';
}

export interface RuleViolationResult {
  type: ViolationType;
  severity: 'warning' | 'breach';
  details: Record<string, unknown>;
}

export interface DailyProfit {
  dayKey: string;
  profit: number;
}

export interface NewsEvent {
  symbol: string;
  impact: 'low' | 'medium' | 'high';
  timestamp: number;
}

export interface NewsCalendarProvider {
  getUpcomingEvents(symbol: string, fromMs: number, toMs: number): Promise<NewsEvent[]>;
}
