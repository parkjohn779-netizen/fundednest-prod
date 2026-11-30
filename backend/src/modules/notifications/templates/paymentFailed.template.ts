import { env } from '../../../config/env';
import { renderEmailLayout } from './emailLayout';
import { usd } from '../../../common/utils/format';

export function renderPaymentFailedEmail(data: { invoiceNumber: string; amount: number }): string {
  return renderEmailLayout({
    preheader: "Your payment didn't go through",
    heading: "Your payment didn't go through",
    intro: `We weren't able to complete your ${usd(data.amount)} payment (${data.invoiceNumber}) — the checkout session expired or your bank declined it. No charge was made. You can pick up right where you left off.`,
    ctaLabel: 'Try Again',
    ctaHref: `${env.CLIENT_URL}/pricing`,
  });
}
