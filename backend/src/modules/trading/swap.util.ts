import { SymbolSpec } from '../market-data/types';

/**
 * Simple symmetric daily carry cost - not a real interest-rate-differential
 * model (this is a prop evaluation platform, not a live broker with
 * per-pair funding desks), but a real, disclosed cost applied the same way
 * a real broker's swap charge would show up on a statement. Both long and
 * short pay the same rate; there's no "long gets paid, short pays" carry
 * trade modeling here.
 */
const FOREX_METAL_SWAP_PIPS_PER_DAY = 1.5;
const CRYPTO_SWAP_RATE_PER_DAY = 0.0003; // 0.03%/day of notional (funding-rate-like)

/**
 * Computes one day's swap charge for an open position, always <= 0 (a cost,
 * never a credit). `rolloverDate` is the day the charge is being applied
 * for - forex/metals triple the charge on Wednesday to account for the
 * weekend, and charge nothing Sat/Sun, so a week adds up to seven days. Crypto trades
 * 24/7 with no weekend gap, so it accrues the same flat rate every day.
 *
 * `quoteCurrencyToUsdRate` converts the charge to USD before it hits the
 * USD balance - pipValue (and crypto notional) are in the symbol's QUOTE
 * currency, so without the rate a JPY-quote pair's swap was charged in yen
 * counted as dollars, ~160x too large. Same conversion contract as
 * computePnl/computeMarginRequired.
 */
export function computeDailySwap(spec: SymbolSpec, price: number, lotSize: number, rolloverDate: Date, quoteCurrencyToUsdRate = 1): number {
  if (spec.category === 'crypto') {
    const notional = price * spec.contractSize * lotSize * quoteCurrencyToUsdRate;
    return -notional * CRYPTO_SWAP_RATE_PER_DAY;
  }
  const day = rolloverDate.getUTCDay();
  if (day === 0 || day === 6) return 0;
  const multiplier = day === 3 ? 3 : 1;
  const pipValue = spec.pipSize * spec.contractSize * lotSize * quoteCurrencyToUsdRate;
  return -pipValue * FOREX_METAL_SWAP_PIPS_PER_DAY * multiplier;
}
