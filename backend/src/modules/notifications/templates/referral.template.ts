import { env } from '../../../config/env';
import { renderEmailLayout } from './emailLayout';
import { usd } from '../../../common/utils/format';

export type ReferralEmailKind = 'qualified' | 'paid';

const COPY: Record<ReferralEmailKind, { heading: string; intro: (name: string, amount: number) => string }> = {
  qualified: {
    heading: 'Referral reward earned',
    intro: (name, amount) => `Hi ${name}, someone you referred just bought their first challenge — you've earned ${usd(amount)}.`,
  },
  paid: {
    heading: 'Referral reward paid',
    intro: (name, amount) => `Hi ${name}, your referral reward of ${usd(amount)} has been sent.`,
  },
};

export function renderReferralEmail(kind: ReferralEmailKind, data: { amount: number; traderName?: string }): string {
  const copy = COPY[kind];
  return renderEmailLayout({
    preheader: copy.heading,
    heading: copy.heading,
    intro: copy.intro(data.traderName ?? 'there', data.amount),
    ctaLabel: 'View Referrals',
    ctaHref: `${env.CLIENT_URL}/dashboard/referrals`,
  });
}
