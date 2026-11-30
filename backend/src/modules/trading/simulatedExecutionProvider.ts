import { AppError } from '../../common/errors/AppError';
import { marketDataService } from '../market-data/marketData.service';
import { ExecutionFillRequest, ExecutionFillResult, ExecutionProvider } from './executionProvider.interface';

const MIN_LATENCY_MS = 15;
const MAX_LATENCY_MS = 180;

export class SimulatedExecutionProvider implements ExecutionProvider {
  async fillMarketOrder(request: ExecutionFillRequest): Promise<ExecutionFillResult> {
    const quote = marketDataService.getFreshQuote(request.symbol);
    if (!quote) throw AppError.badRequest(`No live quote available for ${request.symbol} right now`);

    const price = request.side === 'buy' ? quote.ask : quote.bid;
    const latencyMs = Math.round(MIN_LATENCY_MS + Math.random() * (MAX_LATENCY_MS - MIN_LATENCY_MS));

    return { price, filledAt: new Date(), latencyMs };
  }
}

export const simulatedExecutionProvider = new SimulatedExecutionProvider();
