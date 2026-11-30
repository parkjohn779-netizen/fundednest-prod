export interface ExecutionFillRequest {
  symbol: string;
  side: 'buy' | 'sell';
  lotSize: number;
}

export interface ExecutionFillResult {
  price: number;
  filledAt: Date;
  latencyMs: number;
}

/**
 * Abstraction over "who actually fills the order". `SimulatedExecutionProvider`
 * is the only implementation today; a future MT5/cTrader/DXtrade bridge
 * implements the same interface and can be swapped in via a factory without
 * touching the execution service or any rule/fraud logic built on top of it.
 */
export interface ExecutionProvider {
  fillMarketOrder(request: ExecutionFillRequest): Promise<ExecutionFillResult>;
}
