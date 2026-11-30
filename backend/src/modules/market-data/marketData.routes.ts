import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { requireAuth, requireRole } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { marketDataService, isQuoteStale } from './marketData.service';
import { tickTelemetry } from './tickTelemetry';
import { SUPPORTED_SYMBOLS } from './symbols';
import { parseResolutionToMinutes } from './candleAggregator';
import { getCandlesSchema } from './marketData.validation';

const router = Router();

router.get(
  '/status',
  requireAuth,
  requireRole('admin', 'super_admin', 'risk_manager'),
  asyncHandler(async (_req, res) => {
    const quotes = marketDataService.getAllQuotes();
    const now = Date.now();
    const telemetryBySymbol = new Map(tickTelemetry.snapshot(now).map((t) => [t.symbol, t]));
    res.status(200).json({
      success: true,
      data: {
        ...marketDataService.getStatus(),
        symbolsTracked: SUPPORTED_SYMBOLS.length,
        symbolsLive: quotes.length,
        symbols: quotes.map((q) => {
          const t = telemetryBySymbol.get(q.symbol);
          return {
            symbol: q.symbol,
            lastTickAgoMs: now - q.timestamp,
            stale: isQuoteStale(q.symbol, q.timestamp),
            ticksPerMin: t?.ticksPerMin ?? 0,
            gapP50Ms: t?.gapP50Ms ?? null,
            gapP95Ms: t?.gapP95Ms ?? null,
            gapP99Ms: t?.gapP99Ms ?? null,
            repeatedPricePct: t?.repeatedPricePct ?? null,
          };
        }),
      },
    });
  }),
);

router.get(
  '/price-authority',
  requireAuth,
  requireRole('admin', 'super_admin', 'risk_manager'),
  asyncHandler(async (_req, res) => {
    res.status(200).json({ success: true, data: marketDataService.getPriceAuthorityTelemetry() });
  }),
);

router.get('/symbols', (_req, res) => {
  res.status(200).json({ success: true, data: SUPPORTED_SYMBOLS });
});

router.get(
  '/quotes',
  asyncHandler(async (_req, res) => {
    res.status(200).json({ success: true, data: marketDataService.getAllQuotes() });
  }),
);

router.get(
  '/candles/:symbol',
  validate(getCandlesSchema),
  asyncHandler(async (req, res) => {
    // validate() has already coerced/bounded these - req.query.limit/to are
    // real numbers (or undefined) here, not raw query-string values.
    const limit = req.query.limit as number | undefined;
    const to = req.query.to as number | undefined;
    const resolutionMinutes = req.query.resolution ? parseResolutionToMinutes(String(req.query.resolution)) : 1;
    res.status(200).json({ success: true, data: marketDataService.getCandles(req.params.symbol, resolutionMinutes, limit, to) });
  }),
);

export default router;
