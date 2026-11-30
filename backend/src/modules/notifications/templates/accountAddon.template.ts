import { env } from '../../../config/env';
import { renderEmailLayout } from './emailLayout';

export type AccountAddonEmailKind = 'reset_purchased' | 'loss_protection_purchased' | 'fast_track_purchased';

const COPY: Record<AccountAddonEmailKind, { heading: string; intro: (name: string, accountNumber: string) => string }> = {
  reset_purchased: {
    heading: 'Your account has been reset',
    intro: (name, accountNumber) =>
      `Hi ${name}, account ${accountNumber} has been reset to its starting balance and is back at Phase 1 - a fresh evaluation, starting now.`,
  },
  loss_protection_purchased: {
    heading: 'Loss protection added',
    intro: (name, accountNumber) =>
      `Hi ${name}, loss protection is now active on account ${accountNumber} - your next breach on this account gets one-time forgiveness instead of ending the account.`,
  },
  fast_track_purchased: {
    heading: 'Fast track added',
    intro: (name, accountNumber) =>
      `Hi ${name}, fast track is now active on account ${accountNumber} - the minimum trading day requirement has been reduced so you can reach funding sooner.`,
  },
};

export function renderAccountAddonEmail(kind: AccountAddonEmailKind, data: { accountNumber: string; traderName?: string }): string {
  const copy = COPY[kind];
  return renderEmailLayout({
    preheader: copy.heading,
    heading: copy.heading,
    intro: copy.intro(data.traderName ?? 'there', data.accountNumber),
    ctaLabel: 'View Account',
    ctaHref: `${env.CLIENT_URL}/dashboard/challenges`,
  });
}
