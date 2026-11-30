import { describe, expect, it } from 'vitest';
import { checkPayoutEligibility, computeAvailableProfit, computePayoutSplit } from '../../src/modules/payouts/payout.rules';

describe('computeAvailableProfit', () => {
  it('only makes profit above the 5% reserve threshold available', () => {
    // $10,000 account, $550 profit (5.5%) -> only the $50 above the 5% reserve is payable.
    expect(computeAvailableProfit(10550, 10000, 0)).toBe(50);
  });

  it('is the balance gain minus the reserve minus anything already paid out', () => {
    expect(computeAvailableProfit(112000, 100000, 5000)).toBe(2000);
  });

  it('floors at zero when profit has not yet cleared the reserve threshold', () => {
    expect(computeAvailableProfit(103000, 100000, 0)).toBe(0);
  });

  it('floors at zero when the account is at or below its initial balance', () => {
    expect(computeAvailableProfit(98000, 100000, 0)).toBe(0);
  });

  it('floors at zero when prior payouts have consumed all profit above the reserve', () => {
    expect(computeAvailableProfit(110000, 100000, 5000)).toBe(0);
  });

  it('supports a custom reserve percentage', () => {
    expect(computeAvailableProfit(11000, 10000, 0, 10)).toBe(0);
    expect(computeAvailableProfit(11500, 10000, 0, 10)).toBe(500);
  });
});

describe('checkPayoutEligibility', () => {
  it('rejects accounts that are not funded (still in an evaluation phase)', () => {
    const result = checkPayoutEligibility('active', 'phase_1', false, 1000, 5000);
    expect(result.eligible).toBe(false);
  });

  it('rejects a funded account without the payoutEligible flag', () => {
    const result = checkPayoutEligibility('active', 'funded', false, 1000, 5000);
    expect(result.eligible).toBe(false);
  });

  it('rejects a funded account whose status is not active (breached/suspended/frozen)', () => {
    const result = checkPayoutEligibility('breached', 'funded', true, 1000, 5000);
    expect(result.eligible).toBe(false);
  });

  it('rejects a non-positive requested amount', () => {
    const result = checkPayoutEligibility('active', 'funded', true, 0, 5000);
    expect(result.eligible).toBe(false);
  });

  it('rejects a request larger than available profit', () => {
    const result = checkPayoutEligibility('active', 'funded', true, 6000, 5000);
    expect(result.eligible).toBe(false);
    expect(result.reason).toMatch(/exceeds available profit/);
  });

  it('approves a valid request within available profit', () => {
    const result = checkPayoutEligibility('active', 'funded', true, 4000, 5000);
    expect(result.eligible).toBe(true);
  });

  it('approves a request exactly equal to available profit', () => {
    const result = checkPayoutEligibility('active', 'funded', true, 5000, 5000);
    expect(result.eligible).toBe(true);
  });
});

describe('computePayoutSplit', () => {
  it('splits 80/20 correctly', () => {
    const split = computePayoutSplit(1000, 80);
    expect(split.traderShare).toBe(800);
    expect(split.firmShare).toBe(200);
  });

  it('handles a 90% profit split', () => {
    const split = computePayoutSplit(2500, 90);
    expect(split.traderShare).toBe(2250);
    expect(split.firmShare).toBe(250);
  });

  it('trader and firm shares always sum to the requested amount', () => {
    const split = computePayoutSplit(999.99, 73);
    expect(Number((split.traderShare + split.firmShare).toFixed(2))).toBeCloseTo(999.99, 2);
  });
});
