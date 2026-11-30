export interface SymbolSpec {
  symbol: string;
  displayName: string;
  category: 'forex' | 'metal' | 'crypto';
  pipSize: number;
  contractSize: number; // units per 1.0 lot
  basePrice: number; // used to seed the mock feed
  dailyVolatilityPercent: number; // used to size the mock feed's random walk
  priceDecimals: number; // display precision (MT-style: 5 forex, 3 JPY, 2 metals/large-cap crypto)
  spreadPips: number; // synthetic spread applied when the feed delivers price-only ticks
  /** Caps effective leverage for margin on this symbol (e.g. 2 for crypto); account leverage applies when undefined. */
  maxLeverage?: number;
}

export interface Quote {
  symbol: string;
  bid: number;
  ask: number;
  timestamp: number;
  /**
   * Whether bid/ask came from the provider or were manufactured by us.
   *
   * Twelve Data's WebSocket publishes a single last price, so its bid and ask
   * are derived as `price ± (pipSize × spreadPips) / 2` from a hardcoded
   * constant per symbol. That constant never moves, which means the platform
   * shows - and fills against - a spread that cannot widen at news, at
   * rollover, or in thin liquidity the way a real one does.
   *
   * Recorded per tick and surfaced in admin telemetry so this is a visible
   * property of the feed rather than an invisible assumption. Absent means
   * unknown, which is treated as synthetic - the conservative reading.
   */
  spreadSource?: 'provider' | 'synthetic';
}

export interface HistoricalBar {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
}

/** History tiers the candle aggregator stores natively. Intraday charts resample the 1-minute tier; 1H/4H resample the hourly tier; daily+ charts read the daily tier - this is what gives high-timeframe charts months of depth instead of only as much as the 1-minute buffer holds. */
export type HistoryTierMinutes = 1 | 60 | 1440;

export interface MarketDataProvider {
  start(symbols: string[]): Promise<void>;
  stop(): Promise<void>;
  getQuote(symbol: string): Quote | undefined;
  onQuote(handler: (quote: Quote) => void): void;
  /** Optional: providers backed by a real historical bars endpoint can pre-seed the candle aggregator on startup. `resolutionMinutes` selects the history tier (1, 60, or 1440); providers that only serve one granularity may ignore it. */
  getHistoricalBars?(symbol: string, resolutionMinutes?: HistoryTierMinutes): Promise<HistoricalBar[]>;
  /**
   * Optional: the provider's own name for one of our canonical symbols, where
   * they differ (MetaApi brokers decorate symbols - XAUUSD.sml). Surfaced in
   * admin telemetry so an operator can see exactly which instrument a price
   * is really coming from instead of assuming the mapping worked.
   */
  getBrokerSymbol?(symbol: string): string | undefined;
}
