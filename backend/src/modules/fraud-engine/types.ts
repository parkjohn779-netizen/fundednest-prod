import { FraudSignalType } from '../../models/FraudSignal';

export interface DetectedSignal {
  type: FraudSignalType;
  weight: number;
  evidence: Record<string, unknown>;
}

export interface TradeSample {
  symbol: string;
  side: 'buy' | 'sell';
  lotSize: number;
  openedAtMs: number;
  closedAtMs?: number;
}

export interface IpReputationResult {
  isVpn: boolean;
  isProxy: boolean;
  isTor: boolean;
  countryCode?: string;
  asn?: string;
}

export interface IpReputationProvider {
  lookup(ip: string): Promise<IpReputationResult>;
}
