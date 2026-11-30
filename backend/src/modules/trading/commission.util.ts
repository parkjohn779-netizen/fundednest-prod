import { SymbolSpec } from '../market-data/types';

/** Round-turn commission for forex/metals - a typical ECN-style flat rate per lot, charged entirely at close since these instruments have a well-established "round turn" lot convention. */
const FOREX_METAL_COMMISSION_PER_LOT = 7;

/** Crypto has no round-turn lot convention, so commission is charged per side (open and close) as a percentage of notional value - a typical crypto-CFD/exchange taker-fee-style rate. */
const CRYPTO_COMMISSION_RATE = 0.0005; // 0.05% of notional, per side

/** Commission charged when a position (or a partial-fill portion of one) opens. Zero for forex/metals - their cost is the single round-turn charge collected on close, not split across open+close. */
export function computeOpenCommission(spec: SymbolSpec, price: number, lotSize: number): number {
  if (spec.category !== 'crypto') return 0;
  return price * spec.contractSize * lotSize * CRYPTO_COMMISSION_RATE;
}

/** Commission charged when a position (or a partial-close portion of one) closes. */
export function computeCloseCommission(spec: SymbolSpec, price: number, lotSize: number): number {
  if (spec.category === 'crypto') return price * spec.contractSize * lotSize * CRYPTO_COMMISSION_RATE;
  return FOREX_METAL_COMMISSION_PER_LOT * lotSize;
}
