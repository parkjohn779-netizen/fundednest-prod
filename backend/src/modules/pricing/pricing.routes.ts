import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler';
import { PricingService } from './pricing.service';
import { getFxRates } from './fxRates.service';
import { AppError } from '../../common/errors/AppError';

const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const grouped = await PricingService.groupedForWebsite();
    res.status(200).json({ success: true, data: grouped });
  }),
);

// Public single-plan lookup - powers the checkout details page, which needs
// an authoritative (server-priced) plan summary for a plan id from the URL
// rather than trusting whatever the pricing page happened to have in memory.
router.get(
  '/plans/:id',
  asyncHandler(async (req, res) => {
    const plan = await PricingService.getPlanById(req.params.id);
    if (!plan || !plan.isActive) throw AppError.notFound('Challenge plan not found');
    res.status(200).json({
      success: true,
      data: {
        id: plan._id,
        name: plan.name,
        challengeType: plan.challengeType,
        accountSize: plan.accountSize,
        priceUsd: plan.priceUsd,
        profitSplit: plan.profitSplit,
      },
    });
  }),
);

router.get(
  '/fx-rates',
  asyncHandler(async (_req, res) => {
    const rates = await getFxRates();
    res.status(200).json({ success: true, data: rates });
  }),
);

export default router;
