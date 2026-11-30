import { describe, expect, it } from 'vitest';
import { buildRuleSet } from '../../src/modules/challenges/ruleSets';
import { checkConsistencyRule } from '../../src/modules/rule-engine/consistency.rules';

describe('buildRuleSet', () => {
  it('forces no consistency rule (100) on two_step regardless of ruleSetKey', () => {
    for (const key of ['standard', 'aggressive', 'vip', 'custom'] as const) {
      expect(buildRuleSet(key, 'two_step').consistencyRulePercent).toBe(100);
    }
  });

  it('forces no consistency rule (100) on one_step regardless of ruleSetKey', () => {
    for (const key of ['standard', 'aggressive', 'vip', 'custom'] as const) {
      expect(buildRuleSet(key, 'one_step').consistencyRulePercent).toBe(100);
    }
  });

  it('cannot have the consistency rule reintroduced on an evaluation account via overrides', () => {
    const ruleSet = buildRuleSet('standard', 'two_step', { consistencyRulePercent: 30 });
    expect(ruleSet.consistencyRulePercent).toBe(100);
  });

  it('applies the aggressive Instant Funding / Live risk profile', () => {
    for (const kind of ['instant_funding', 'live'] as const) {
      const ruleSet = buildRuleSet('standard', kind);
      expect(ruleSet.dailyLossPercent).toBe(3);
      expect(ruleSet.totalLossPercent).toBe(6);
      expect(ruleSet.minTradingDays).toBe(8);
      expect(ruleSet.maxLotSize).toBe(2);
      // Unlike the evaluation tiers, Instant Funding/Live keeps a real,
      // enforced consistency rule (see ruleEngine.service.ts).
      expect(ruleSet.consistencyRulePercent).toBe(10);
    }
  });

  it('tightens the standard evaluation tier', () => {
    const ruleSet = buildRuleSet('standard', 'two_step');
    expect(ruleSet.dailyLossPercent).toBe(3);
    expect(ruleSet.totalLossPercent).toBe(6);
    expect(ruleSet.minTradingDays).toBe(5);
    expect(ruleSet.maxLotSize).toBe(4);
  });

  it('keeps the aggressive and VIP paid tiers looser than standard', () => {
    const standard = buildRuleSet('standard', 'two_step');
    const aggressive = buildRuleSet('aggressive', 'two_step');
    const vip = buildRuleSet('vip', 'two_step');

    expect(aggressive.dailyLossPercent).toBeGreaterThan(standard.dailyLossPercent);
    expect(aggressive.totalLossPercent).toBeGreaterThan(standard.totalLossPercent);
    expect(aggressive.maxLotSize).toBeGreaterThan(standard.maxLotSize);
    expect(vip.minTradingDays).toBeLessThan(standard.minTradingDays);
    expect(vip.maxLotSize).toBeGreaterThan(standard.maxLotSize);
  });

  it('a 100% consistency limit can never be violated, for any distribution of profitable days', () => {
    // Mirrors ruleSets.ts's own reasoning for using 100 as the "disabled"
    // sentinel - a single day's profit can never exceed the sum of every
    // profitable day.
    const scenarios = [
      [{ dayKey: '2026-01-01', profit: 1000 }],
      [
        { dayKey: '2026-01-01', profit: 1 },
        { dayKey: '2026-01-02', profit: 999 },
      ],
      [
        { dayKey: '2026-01-01', profit: 500 },
        { dayKey: '2026-01-02', profit: -200 },
        { dayKey: '2026-01-03', profit: 500 },
      ],
    ];
    for (const dailyProfits of scenarios) {
      expect(checkConsistencyRule(dailyProfits, 100).violated).toBe(false);
    }
  });
});
