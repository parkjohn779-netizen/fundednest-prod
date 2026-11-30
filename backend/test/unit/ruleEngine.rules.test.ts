import { describe, expect, it } from 'vitest';
import { checkDailyLoss, checkTotalLoss } from '../../src/modules/rule-engine/drawdown.rules';
import { checkProfitTarget } from '../../src/modules/rule-engine/profitTarget.rules';
import { checkConsistencyRule } from '../../src/modules/rule-engine/consistency.rules';
import { hasMetMinimumTradingDays, countDistinctTradingDays } from '../../src/modules/rule-engine/tradingDays.rules';
import { checkLotSizeConsistency } from '../../src/modules/rule-engine/lotSizeConsistency.rules';
import { checkNewsRestriction } from '../../src/modules/rule-engine/newsRestriction.rules';
import { isWeekendHoldingViolation, isWeekendWindow } from '../../src/modules/rule-engine/weekendHolding.rules';
import { checkLatencyAbuse, checkTickManipulation } from '../../src/modules/rule-engine/executionAbuse.rules';
import { hasCompletedFullCalendarMonth, checkScalingEligibility } from '../../src/modules/rule-engine/scaling.rules';

describe('drawdown rules', () => {
  it('flags daily loss breach once equity drops more than 5% below day-start equity', () => {
    const result = checkDailyLoss(94_000, 100_000, 5);
    expect(result.breached).toBe(true);
    expect(result.usedPercent).toBeCloseTo(6, 5);
  });

  it('does not flag daily loss inside the allowed band', () => {
    const result = checkDailyLoss(96_000, 100_000, 5);
    expect(result.breached).toBe(false);
  });

  it('flags total loss breach at exactly the boundary minus a cent', () => {
    const result = checkTotalLoss(89_999, 100_000, 10);
    expect(result.breached).toBe(true);
  });

  it('does not flag total loss exactly at the threshold', () => {
    const result = checkTotalLoss(90_000, 100_000, 10);
    expect(result.breached).toBe(false);
  });

  it('trailing mode ratchets the floor up with the equity high-water mark', () => {
    // HWM 120k, allowed loss 10% of INITIAL (10k) -> floor 110k.
    expect(checkTotalLoss(109_999, 100_000, 10, 'trailing', 120_000).breached).toBe(true);
    expect(checkTotalLoss(110_000, 100_000, 10, 'trailing', 120_000).breached).toBe(false);
    expect(checkTotalLoss(110_000, 100_000, 10, 'trailing', 120_000).thresholdEquity).toBe(110_000);
  });

  it('trailing mode on a fresh account (HWM <= initial) is exactly the static floor', () => {
    const trailing = checkTotalLoss(90_000, 100_000, 10, 'trailing', 100_000);
    const staticMode = checkTotalLoss(90_000, 100_000, 10);
    expect(trailing.breached).toBe(staticMode.breached);
    expect(trailing.thresholdEquity).toBe(staticMode.thresholdEquity);
  });

  it('static mode ignores the high-water mark entirely - the historical behavior', () => {
    // Even with HWM at 120k, static floor stays 90k.
    expect(checkTotalLoss(95_000, 100_000, 10, 'static', 120_000).breached).toBe(false);
    expect(checkTotalLoss(95_000, 100_000, 10, 'static', 120_000).thresholdEquity).toBe(90_000);
  });
});

describe('profit target rule', () => {
  it('reaches one-step 10% target', () => {
    const result = checkProfitTarget(110_000, 100_000, 10);
    expect(result.reached).toBe(true);
  });

  it('does not reach two-step phase 1 8% target early', () => {
    const result = checkProfitTarget(107_000, 100_000, 8);
    expect(result.reached).toBe(false);
  });
});

describe('consistency rule (max 40% of profit from one day)', () => {
  it('violates when a single day contributes more than 40% of total profit', () => {
    const result = checkConsistencyRule(
      [
        { dayKey: '2026-01-01', profit: 5000 },
        { dayKey: '2026-01-02', profit: 1000 },
        { dayKey: '2026-01-03', profit: 1000 },
      ],
      40,
    );
    expect(result.violated).toBe(true);
    expect(result.bestDayShare).toBeCloseTo((5000 / 7000) * 100, 5);
  });

  it('passes when profit is spread within the 40% cap', () => {
    const result = checkConsistencyRule(
      [
        { dayKey: '2026-01-01', profit: 3000 },
        { dayKey: '2026-01-02', profit: 3000 },
        { dayKey: '2026-01-03', profit: 3000 },
      ],
      40,
    );
    expect(result.violated).toBe(false);
  });

  // Losing days are still excluded from the denominator, but a lone
  // profitable day no longer counts as a violation: at 100% share it fails
  // any cap by arithmetic rather than by anything the trader did. A 40% cap
  // needs ceil(100/40) = 3 profitable days before it is satisfiable at all.
  it('ignores losing days in the denominator without failing a trader who has only one profitable day', () => {
    const result = checkConsistencyRule(
      [
        { dayKey: '2026-01-01', profit: 4000 },
        { dayKey: '2026-01-02', profit: -2000 },
      ],
      40,
    );
    expect(result.violated).toBe(false);
    expect(result.notYetAssessable).toBe(true);
    expect(result.daysNeededForCompliance).toBe(3);
  });

  it('excludes losing days once enough profitable days exist to assess', () => {
    const result = checkConsistencyRule(
      [
        { dayKey: '2026-01-01', profit: 4000 },
        { dayKey: '2026-01-02', profit: -2000 },
        { dayKey: '2026-01-03', profit: 100 },
        { dayKey: '2026-01-04', profit: 100 },
      ],
      40,
    );
    // 4000 of 4200 profitable-day total - genuinely lopsided, and the losing
    // day did not dilute it.
    expect(result.violated).toBe(true);
    expect(result.bestDayShare).toBeCloseTo((4000 / 4200) * 100, 5);
  });
});

describe('minimum trading days rule', () => {
  it('requires at least 3 distinct trading days', () => {
    expect(hasMetMinimumTradingDays(['2026-01-01', '2026-01-01', '2026-01-02'], 3)).toBe(false);
    expect(hasMetMinimumTradingDays(['2026-01-01', '2026-01-02', '2026-01-03'], 3)).toBe(true);
  });

  it('counts distinct days only', () => {
    expect(countDistinctTradingDays(['2026-01-01', '2026-01-01', '2026-01-01'])).toBe(1);
  });
});

describe('lot size consistency rule', () => {
  it('flags a lot size spike far beyond the trailing average', () => {
    const result = checkLotSizeConsistency([0.1, 0.1, 0.1, 0.1], 1, 3);
    expect(result.violated).toBe(true);
  });

  it('allows a lot size within the allowed multiple', () => {
    const result = checkLotSizeConsistency([0.5, 0.6, 0.5], 1, 3);
    expect(result.violated).toBe(false);
  });
});

describe('news restriction rule', () => {
  const event = { symbol: 'XAUUSD', impact: 'high' as const, timestamp: 1_700_000_000_000 };

  it('blocks orders inside the buffer window before news', () => {
    const orderTime = event.timestamp - 60_000; // 1 min before
    const result = checkNewsRestriction(orderTime, [event], 2);
    expect(result.restricted).toBe(true);
  });

  it('allows orders outside the buffer window', () => {
    const orderTime = event.timestamp - 5 * 60_000; // 5 min before
    const result = checkNewsRestriction(orderTime, [event], 2);
    expect(result.restricted).toBe(false);
  });
});

describe('weekend holding rule', () => {
  it('detects the Friday-evening UTC weekend window', () => {
    expect(isWeekendWindow(new Date('2026-01-16T22:00:00Z'))).toBe(true); // Friday night
  });

  it('detects Saturday as within the weekend window', () => {
    expect(isWeekendWindow(new Date('2026-01-17T12:00:00Z'))).toBe(true);
  });

  it('does not flag a position closed before the weekend window', () => {
    const openedAt = new Date('2026-01-16T10:00:00Z');
    const closedAt = new Date('2026-01-16T15:00:00Z');
    expect(isWeekendHoldingViolation(openedAt, closedAt, false)).toBe(false);
  });

  it('flags a position still open into the weekend window', () => {
    const openedAt = new Date('2026-01-16T10:00:00Z');
    const stillOpenAt = new Date('2026-01-17T09:00:00Z');
    expect(isWeekendHoldingViolation(openedAt, stillOpenAt, false)).toBe(true);
  });

  it('never flags when weekend holding is explicitly allowed', () => {
    const openedAt = new Date('2026-01-16T10:00:00Z');
    const stillOpenAt = new Date('2026-01-17T09:00:00Z');
    expect(isWeekendHoldingViolation(openedAt, stillOpenAt, true)).toBe(false);
  });
});

describe('execution abuse rules', () => {
  it('flags sustained sub-threshold latency as abuse', () => {
    const latencies = Array(12).fill(20);
    const result = checkLatencyAbuse(latencies, 50, 0.6, 10);
    expect(result.violated).toBe(true);
  });

  it('does not flag a small sample size', () => {
    const result = checkLatencyAbuse([10, 15], 50, 0.6, 10);
    expect(result.violated).toBe(false);
  });

  it('flags repeated sub-second round trips as tick manipulation', () => {
    const durations = Array(10).fill(300);
    const result = checkTickManipulation(durations, 800, 8);
    expect(result.violated).toBe(true);
  });

  it('does not flag normal hold durations', () => {
    const durations = [60_000, 120_000, 300_000];
    const result = checkTickManipulation(durations, 800, 8);
    expect(result.violated).toBe(false);
  });
});

describe('scaling plan rules', () => {
  it('treats a cycle as complete once the calendar month has fully elapsed', () => {
    const cycleStart = new Date('2026-01-15T00:00:00Z');
    expect(hasCompletedFullCalendarMonth(cycleStart, new Date('2026-02-14T23:59:59Z'))).toBe(false);
    expect(hasCompletedFullCalendarMonth(cycleStart, new Date('2026-02-15T00:00:00Z'))).toBe(true);
    expect(hasCompletedFullCalendarMonth(cycleStart, new Date('2026-03-01T00:00:00Z'))).toBe(true);
  });

  it('is eligible with sufficient growth and zero violations', () => {
    const result = checkScalingEligibility(12, 0, 0, 4);
    expect(result.eligible).toBe(true);
  });

  it('is not eligible below the required growth threshold', () => {
    const result = checkScalingEligibility(9, 0, 0, 4);
    expect(result.eligible).toBe(false);
  });

  it('is not eligible with any violations, even below-breach warnings', () => {
    const result = checkScalingEligibility(15, 1, 0, 4);
    expect(result.eligible).toBe(false);
  });

  it('is not eligible once the max scaling level has been reached', () => {
    const result = checkScalingEligibility(20, 0, 4, 4);
    expect(result.eligible).toBe(false);
    expect(result.atMaxLevel).toBe(true);
  });
});
