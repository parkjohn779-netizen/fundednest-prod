import { Router } from 'express';
import { TradingController } from './trading.controller';
import { validate } from '../../common/middleware/validate';
import { requireAuthOrApiKey } from '../../common/middleware/auth';
import { requireAccountOwnership } from '../../common/middleware/accountOwnership';
import { tradingRateLimiter } from '../../common/middleware/rateLimiter';
import { placeOrderSchema, closePositionSchema, modifyPositionSchema } from './trading.validation';

const router = Router();

// requireAuthOrApiKey (not requireAuth) on every route here - this is the
// surface algo traders script against with an API key instead of a JWT.

router.post('/orders', requireAuthOrApiKey, tradingRateLimiter, validate(placeOrderSchema), TradingController.placeOrder);
router.post('/positions/:positionId/close', requireAuthOrApiKey, tradingRateLimiter, validate(closePositionSchema), TradingController.closePosition);
router.patch('/positions/:positionId', requireAuthOrApiKey, tradingRateLimiter, validate(modifyPositionSchema), TradingController.modifyPosition);
router.post('/orders/:positionId/cancel', requireAuthOrApiKey, tradingRateLimiter, validate(closePositionSchema), TradingController.cancelOrder);

router.get('/accounts/:accountId/positions', requireAuthOrApiKey, requireAccountOwnership, TradingController.openPositions);
router.get('/accounts/:accountId/orders', requireAuthOrApiKey, requireAccountOwnership, TradingController.pendingOrders);
router.get('/accounts/:accountId/history', requireAuthOrApiKey, requireAccountOwnership, TradingController.history);
router.get('/accounts/:accountId/equity-history', requireAuthOrApiKey, requireAccountOwnership, TradingController.equityHistory);
router.get('/accounts/:accountId/statement', requireAuthOrApiKey, requireAccountOwnership, TradingController.statement);

export default router;
