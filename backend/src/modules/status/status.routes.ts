import { Router } from 'express';
import mongoose from 'mongoose';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { marketDataService, isQuoteStale } from '../market-data/marketData.service';
import { getSymbolSpec } from '../market-data/symbols';
import { isMarketOpenForCategory } from '../market-data/marketHours';

const router = Router();

type ComponentStatus = 'operational' | 'degraded' | 'down';

/**
 * Public platform status - REAL telemetry only, nothing asserted that isn't
 * measured in this process. Deliberately public-safe: component health and
 * live-symbol counts, no vendor names, no internals. If this handler runs
 * at all, the API and auth layer (same process, same middleware stack) are
 * up - that is the honest meaning of the first two rows.
 */
router.get('/public', asyncHandler(async (_req, res) => {
  const dbConnected = mongoose.connection.readyState === 1;

  const quotes = marketDataService.getAllQuotes();
  const { degraded } = marketDataService.getStatus();
  const now = new Date();

  let fxLive = 0;
  let fxTotal = 0;
  let cryptoLive = 0;
  let cryptoTotal = 0;
  for (const q of quotes) {
    let category: string;
    try {
      category = getSymbolSpec(q.symbol).category;
    } catch {
      continue;
    }
    const isCrypto = category === 'crypto';
    // A closed market's quotes are legitimately quiet - only count a symbol
    // against feed health while its market is actually open.
    if (!isMarketOpenForCategory(category as never, now)) continue;
    if (isCrypto) {
      cryptoTotal++;
      if (!isQuoteStale(q.symbol, q.timestamp)) cryptoLive++;
    } else {
      fxTotal++;
      if (!isQuoteStale(q.symbol, q.timestamp)) fxLive++;
    }
  }

  const feedStatus = (live: number, total: number): ComponentStatus => {
    if (total === 0) return 'operational'; // market closed - nothing to be stale
    if (live === total) return 'operational';
    if (live > 0) return 'degraded';
    return 'down';
  };

  const components: { component: string; status: ComponentStatus; detail?: string }[] = [
    { component: 'Trading API', status: 'operational' },
    { component: 'Authentication', status: 'operational' },
    { component: 'Database', status: dbConnected ? 'operational' : 'down' },
    {
      component: 'Market Data — Forex & Metals',
      status: degraded ? 'degraded' : feedStatus(fxLive, fxTotal),
      detail: fxTotal > 0 ? `${fxLive}/${fxTotal} symbols live` : 'market closed',
    },
    {
      component: 'Market Data — Crypto',
      status: degraded ? 'degraded' : feedStatus(cryptoLive, cryptoTotal),
      detail: cryptoTotal > 0 ? `${cryptoLive}/${cryptoTotal} symbols live` : undefined,
    },
  ];

  const overall: ComponentStatus = components.some((c) => c.status === 'down')
    ? 'down'
    : components.some((c) => c.status === 'degraded')
      ? 'degraded'
      : 'operational';

  res.status(200).json({ success: true, data: { overall, components, checkedAt: new Date().toISOString() } });
}));

export default router;
