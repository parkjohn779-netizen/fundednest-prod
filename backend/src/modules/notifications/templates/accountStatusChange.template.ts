import { env } from '../../../config/env';
import { renderEmailLayout, EmailSection } from './emailLayout';

export type AccountStatusEmailKind = 'breached' | 'phase_passed' | 'funded' | 'scaled' | 'suspended' | 'frozen' | 'reactivated' | 'closed';

const COPY: Record<AccountStatusEmailKind, { heading: string; intro: (name: string, accountNumber: string, detail?: string) => string; cta: string }> = {
  breached: {
    heading: 'Account breached',
    intro: (name, accountNumber) =>
      `Hi ${name}, account ${accountNumber} has breached its risk limits and trading has been disabled. The specifics are below - you can purchase a reset to restart the evaluation.`,
    cta: 'View Account',
  },
  suspended: {
    heading: 'Account suspended',
    intro: (name, accountNumber) =>
      `Hi ${name}, account ${accountNumber} has been suspended by our team and trading is disabled until it's reviewed. See the reason below, and reach out to support if you have questions.`,
    cta: 'Contact Support',
  },
  frozen: {
    heading: 'Account frozen',
    intro: (name, accountNumber) =>
      `Hi ${name}, account ${accountNumber} has been frozen and trading is temporarily disabled. See the reason below, and reach out to support if you have questions.`,
    cta: 'Contact Support',
  },
  reactivated: {
    heading: 'Account reactivated',
    intro: (name, accountNumber) => `Hi ${name}, good news — account ${accountNumber} is active again and you can resume trading.`,
    cta: 'Go to Dashboard',
  },
  closed: {
    heading: 'Account closed',
    intro: (name, accountNumber) => `Hi ${name}, account ${accountNumber} has been closed and is no longer tradable. Reach out to support if you have questions.`,
    cta: 'Contact Support',
  },
  phase_passed: {
    heading: 'Phase passed — on to the next step',
    intro: (name, accountNumber, detail) =>
      `Congratulations ${name} — account ${accountNumber} has passed this phase of the evaluation${detail ? ` (${detail})` : ''}. Keep up the consistency.`,
    cta: 'View Account',
  },
  funded: {
    heading: "You're funded!",
    intro: (name, accountNumber, detail) =>
      `Congratulations ${name} — account ${accountNumber} has passed the evaluation${detail ? ` (${detail})` : ''} and is now a live funded account. You can start requesting payouts on profit above the reserve threshold.`,
    cta: 'Go to Dashboard',
  },
  scaled: {
    heading: 'Your account was scaled up',
    intro: (name, accountNumber, detail) =>
      `Hi ${name}, account ${accountNumber} grew with a clean record this cycle - ${detail ?? 'your account size and profit split just increased'}.`,
    cta: 'View Account',
  },
};

export function renderAccountStatusChangeEmail(
  kind: AccountStatusEmailKind,
  data: { accountNumber: string; detail?: string; traderName?: string; sections?: EmailSection[] },
): string {
  const copy = COPY[kind];
  const ctaPath = kind === 'suspended' || kind === 'frozen' || kind === 'closed' ? '/support' : '/dashboard/challenges';
  return renderEmailLayout({
    preheader: copy.heading,
    heading: copy.heading,
    intro: copy.intro(data.traderName ?? 'there', data.accountNumber, data.detail),
    sections: data.sections,
    ctaLabel: copy.cta,
    ctaHref: `${env.CLIENT_URL}${ctaPath}`,
  });
}
