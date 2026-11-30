import { SymbolSpec } from './types';

// Spec conventions (MT4/MT5-style):
// - forex: pip 0.0001 (JPY-quoted 0.01), 100k contract, 5 display decimals (JPY 3)
// - metals: XAU pip 0.01 / 100 oz, XAG pip 0.001 / 5000 oz
// - crypto: contract sized so 1.0 lot is a sensible notional; margin capped at
//   1:2 via maxLeverage regardless of account leverage (industry standard)
// basePrice/dailyVolatilityPercent only seed the mock feed - live pricing
// always comes from the real provider.

function fx(symbol: string, displayName: string, basePrice: number, dailyVolatilityPercent: number): SymbolSpec {
  const jpy = symbol.endsWith('JPY');
  return {
    symbol,
    displayName,
    category: 'forex',
    pipSize: jpy ? 0.01 : 0.0001,
    contractSize: 100000,
    basePrice,
    dailyVolatilityPercent,
    priceDecimals: jpy ? 3 : 5,
    spreadPips: 1.5,
  };
}

function crypto(symbol: string, displayName: string, basePrice: number, contractSize: number, priceDecimals: number, spreadPips: number, pipSize: number): SymbolSpec {
  return { symbol, displayName, category: 'crypto', pipSize, contractSize, basePrice, dailyVolatilityPercent: 3.5, priceDecimals, spreadPips, maxLeverage: 2 };
}

export const SUPPORTED_SYMBOLS: SymbolSpec[] = [
  // Majors
  fx('EURUSD', 'Euro / US Dollar', 1.14, 0.5),
  fx('GBPUSD', 'British Pound / US Dollar', 1.34, 0.6),
  fx('USDJPY', 'US Dollar / Japanese Yen', 162, 0.5),
  fx('USDCHF', 'US Dollar / Swiss Franc', 0.81, 0.45),
  fx('AUDUSD', 'Australian Dollar / US Dollar', 0.69, 0.6),
  fx('USDCAD', 'US Dollar / Canadian Dollar', 1.41, 0.5),
  fx('NZDUSD', 'New Zealand Dollar / US Dollar', 0.58, 0.6),
  // Crosses
  fx('EURJPY', 'Euro / Japanese Yen', 185, 0.55),
  fx('EURGBP', 'Euro / British Pound', 0.85, 0.4),
  fx('EURCHF', 'Euro / Swiss Franc', 0.93, 0.4),
  fx('EURAUD', 'Euro / Australian Dollar', 1.65, 0.6),
  fx('EURCAD', 'Euro / Canadian Dollar', 1.61, 0.5),
  fx('EURNZD', 'Euro / New Zealand Dollar', 1.96, 0.65),
  fx('GBPJPY', 'British Pound / Japanese Yen', 217, 0.7),
  fx('GBPCHF', 'British Pound / Swiss Franc', 1.09, 0.55),
  fx('GBPAUD', 'British Pound / Australian Dollar', 1.94, 0.7),
  fx('GBPCAD', 'British Pound / Canadian Dollar', 1.89, 0.6),
  fx('AUDJPY', 'Australian Dollar / Japanese Yen', 112, 0.65),
  fx('AUDNZD', 'Australian Dollar / New Zealand Dollar', 1.19, 0.5),
  fx('AUDCAD', 'Australian Dollar / Canadian Dollar', 0.98, 0.5),
  fx('CADJPY', 'Canadian Dollar / Japanese Yen', 115, 0.55),
  fx('CHFJPY', 'Swiss Franc / Japanese Yen', 200, 0.55),
  fx('NZDJPY', 'New Zealand Dollar / Japanese Yen', 94, 0.65),
  // Metals
  { symbol: 'XAUUSD', displayName: 'Gold / US Dollar', category: 'metal', pipSize: 0.01, contractSize: 100, basePrice: 4000, dailyVolatilityPercent: 1.1, priceDecimals: 2, spreadPips: 25 },
  { symbol: 'XAGUSD', displayName: 'Silver / US Dollar', category: 'metal', pipSize: 0.001, contractSize: 5000, basePrice: 48, dailyVolatilityPercent: 1.8, priceDecimals: 3, spreadPips: 30 },
  // Crypto (1:2 max leverage)
  crypto('BTCUSD', 'Bitcoin / US Dollar', 110000, 1, 2, 30, 1),
  crypto('ETHUSD', 'Ethereum / US Dollar', 4000, 1, 2, 25, 0.1),
  crypto('XRPUSD', 'Ripple / US Dollar', 3, 1000, 4, 30, 0.0001),
  crypto('SOLUSD', 'Solana / US Dollar', 200, 10, 2, 25, 0.01),
  crypto('LTCUSD', 'Litecoin / US Dollar', 120, 10, 2, 25, 0.01),
  crypto('ADAUSD', 'Cardano / US Dollar', 1, 1000, 4, 30, 0.0001),
];

export const SYMBOL_MAP = new Map(SUPPORTED_SYMBOLS.map((s) => [s.symbol, s]));

export function getSymbolSpec(symbol: string): SymbolSpec {
  const spec = SYMBOL_MAP.get(symbol);
  if (!spec) throw new Error(`Unsupported symbol: ${symbol}`);
  return spec;
}
