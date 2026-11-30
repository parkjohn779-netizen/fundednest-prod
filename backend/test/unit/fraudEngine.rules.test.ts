import { describe, expect, it } from 'vitest';
import { checkSharedResource } from '../../src/modules/fraud-engine/multiAccount.rules';
import { checkCopyTradingPattern, checkIdenticalTradePattern } from '../../src/modules/fraud-engine/copyTrading.rules';
import { checkAbnormalFrequency } from '../../src/modules/fraud-engine/frequency.rules';
import { computeRiskScore } from '../../src/modules/fraud-engine/riskScore.service';
import { HeuristicIpReputationProvider } from '../../src/modules/fraud-engine/ipReputation.provider';
import { TradeSample } from '../../src/modules/fraud-engine/types';

describe('shared resource (multi-account) detection', () => {
  it('flags more than the allowed number of distinct users on one IP', () => {
    const result = checkSharedResource(['u1', 'u2', 'u3'], 2);
    expect(result.flagged).toBe(true);
    expect(result.distinctUserCount).toBe(3);
  });

  it('allows a couple of accounts sharing an IP (e.g. household NAT)', () => {
    const result = checkSharedResource(['u1', 'u2'], 2);
    expect(result.flagged).toBe(false);
  });

  it('deduplicates repeated user ids', () => {
    const result = checkSharedResource(['u1', 'u1', 'u1'], 2);
    expect(result.distinctUserCount).toBe(1);
    expect(result.flagged).toBe(false);
  });
});

function buildTrades(count: number, offsetMs: number, lotJitter = 0): TradeSample[] {
  return Array.from({ length: count }, (_, i) => ({
    symbol: 'XAUUSD',
    side: i % 2 === 0 ? 'buy' : 'sell',
    lotSize: 1 + lotJitter,
    openedAtMs: i * 60_000 + offsetMs,
  }));
}

describe('copy trading detection', () => {
  it('flags two accounts whose trades correlate tightly in time and direction', () => {
    const a = buildTrades(10, 0);
    const b = buildTrades(10, 1000); // 1s offset, within 5s window
    const result = checkCopyTradingPattern(a, b);
    expect(result.flagged).toBe(true);
    expect(result.correlationRatio).toBeGreaterThanOrEqual(0.7);
  });

  it('does not flag unrelated trade sequences', () => {
    const a = buildTrades(10, 0);
    const b: TradeSample[] = Array.from({ length: 10 }, (_, i) => ({
      symbol: 'EURUSD',
      side: 'buy',
      lotSize: 0.3,
      openedAtMs: i * 600_000,
    }));
    const result = checkCopyTradingPattern(a, b);
    expect(result.flagged).toBe(false);
  });

  it('skips the check when there is not enough comparable history', () => {
    const a = buildTrades(2, 0);
    const b = buildTrades(2, 500);
    const result = checkCopyTradingPattern(a, b);
    expect(result.flagged).toBe(false);
    expect(result.comparedCount).toBe(2);
  });
});

describe('identical trade pattern detection', () => {
  it('flags matching lot sizes and tight timing as a clone', () => {
    const a = buildTrades(8, 0);
    const b = buildTrades(8, 500);
    const result = checkIdenticalTradePattern(a, b);
    expect(result.flagged).toBe(true);
  });

  it('does not flag when lot sizes diverge beyond tolerance', () => {
    const a = buildTrades(8, 0);
    const b = buildTrades(8, 500, 5); // lot size way off (1 vs 6)
    const result = checkIdenticalTradePattern(a, b);
    expect(result.flagged).toBe(false);
  });
});

describe('abnormal frequency detection', () => {
  it('flags a burst of trades within a tight rolling window', () => {
    const now = Date.now();
    const timestamps = Array.from({ length: 25 }, (_, i) => now + i * 1000); // 25 trades in 25s
    const result = checkAbnormalFrequency(timestamps, 1, 20);
    expect(result.flagged).toBe(true);
  });

  it('does not flag normal trading cadence', () => {
    const now = Date.now();
    const timestamps = Array.from({ length: 5 }, (_, i) => now + i * 5 * 60_000); // 5 trades over 25 min
    const result = checkAbnormalFrequency(timestamps, 1, 20);
    expect(result.flagged).toBe(false);
  });
});

describe('risk score aggregation', () => {
  it('produces a low score with no signals', () => {
    const result = computeRiskScore([]);
    expect(result.score).toBe(0);
    expect(result.level).toBe('low');
  });

  it('escalates to critical when severe signals stack', () => {
    const result = computeRiskScore([
      { type: 'identical_trade_pattern', weight: 35, evidence: {} },
      { type: 'multi_account_same_device', weight: 30, evidence: {} },
      { type: 'multi_account_same_ip', weight: 25, evidence: {} },
    ]);
    expect(result.score).toBeGreaterThanOrEqual(80);
    expect(result.level).toBe('critical');
  });

  it('caps the score at 100', () => {
    const result = computeRiskScore([
      { type: 'identical_trade_pattern', weight: 35, evidence: {} },
      { type: 'multi_account_same_device', weight: 30, evidence: {} },
      { type: 'multi_account_same_ip', weight: 25, evidence: {} },
      { type: 'copy_trading', weight: 20, evidence: {} },
      { type: 'latency_abuse', weight: 25, evidence: {} },
    ]);
    expect(result.score).toBe(100);
  });

  it('applies diminishing weight to repeated occurrences of the same signal', () => {
    const result = computeRiskScore([
      { type: 'abnormal_frequency', weight: 15, evidence: {} },
      { type: 'abnormal_frequency', weight: 15, evidence: {} },
      { type: 'abnormal_frequency', weight: 15, evidence: {} },
    ]);
    // 15 + 7.5 + 5 = 27.5 -> rounds to 28, well below linear 45
    expect(result.score).toBeLessThan(45);
    expect(result.score).toBe(28);
  });
});

describe('heuristic IP reputation provider', () => {
  it('never flags private/loopback ranges', async () => {
    const provider = new HeuristicIpReputationProvider();
    const result = await provider.lookup('192.168.1.10');
    expect(result.isVpn).toBe(false);
    expect(result.countryCode).toBe('LOCAL');
  });

  it('defaults public IPs to unflagged without a live intelligence feed', async () => {
    const provider = new HeuristicIpReputationProvider();
    const result = await provider.lookup('8.8.8.8');
    expect(result.isVpn).toBe(false);
    expect(result.isProxy).toBe(false);
    expect(result.isTor).toBe(false);
  });
});
