import { env } from '../../../config/env';
import { renderEmailLayout, EmailSection } from './emailLayout';
import { usd } from '../../../common/utils/format';

export type PayoutEmailStatus = 'requested' | 'approved' | 'rejected' | 'paid';

const COPY: Record<PayoutEmailStatus, { heading: string; intro: (name: string, amount: number) => string }> = {
  requested: {
    heading: 'Payout request received',
    intro: (name, amount) => `Hi ${name}, we've received your payout request for ${usd(amount)}. Our team will review it shortly.`,
  },
  approved: {
    heading: 'Your payout has been approved',
    intro: (name, amount) => `Hi ${name}, your payout request of ${usd(amount)} has been approved and is queued for transfer.`,
  },
  rejected: {
    heading: 'Your payout request was not approved',
    intro: (name, amount) =>
      `Hi ${name}, your payout request of ${usd(amount)} was not approved. See the reason below, and reach out to support if you have questions.`,
  },
  paid: {
    heading: 'Your payout has been sent',
    intro: (name, amount) => `Hi ${name}, ${usd(amount)} has been transferred to your payout destination. It may take a few business days to arrive.`,
  },
};

export function renderPayoutStatusEmail(
  status: PayoutEmailStatus,
  data: { accountNumber: string; amount: number; reason?: string; traderName?: string },
): string {
  const copy = COPY[status];
  const sections: EmailSection[] = [
    {
      label: 'PAYOUT DETAILS',
      rows: [
        { label: 'Account', value: data.accountNumber },
        { label: 'Amount', value: `${usd(data.amount)}` },
      ],
    },
  ];

  // A rejection reason is a sentence, not a label/value pair, and it's the
  // one thing a rejected trader actually needs to read - giving it its own
  // danger-toned callout instead of burying it in the intro paragraph makes
  // it impossible to miss.
  if (status === 'rejected' && data.reason) {
    sections.push({ label: 'REASON', tone: 'danger', body: data.reason });
  }

  return renderEmailLayout({
    preheader: copy.heading,
    heading: copy.heading,
    intro: copy.intro(data.traderName ?? 'there', data.amount),
    sections,
    ctaLabel: 'View Payouts',
    ctaHref: `${env.CLIENT_URL}/dashboard/payouts`,
  });
}
