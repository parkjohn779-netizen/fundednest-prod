export function countDistinctTradingDays(tradeDayKeys: string[]): number {
  return new Set(tradeDayKeys).size;
}

export function hasMetMinimumTradingDays(tradeDayKeys: string[], minTradingDays: number): boolean {
  return countDistinctTradingDays(tradeDayKeys) >= minTradingDays;
}

export function dayKeyFromDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
