import { env } from '../../../config/env';
import { renderEmailLayout } from './emailLayout';

export type UserSecurityEmailKind =
  | 'suspended'
  | 'reactivated'
  | 'welcome'
  | 'payout_destination_changed'
  | 'password_changed'
  | 'password_reset_completed'
  | 'two_factor_enabled'
  | 'two_factor_disabled';

export function renderEmailVerificationEmail(data: { traderName?: string; link: string }): string {
  return renderEmailLayout({
    preheader: 'Verify your email',
    heading: 'Verify your email',
    intro: `Hi ${data.traderName ?? 'there'}, please confirm this is your email address. You'll need this before you can request a payout. The link works for 7 days.`,
    ctaLabel: 'Verify Email',
    ctaHref: data.link,
  });
}

export function renderUserSecurityEmail(
  kind: UserSecurityEmailKind,
  data: { traderName?: string; reason?: string },
): string {
  const name = data.traderName ?? 'there';

  if (kind === 'payout_destination_changed') {
    return renderEmailLayout({
      preheader: 'A new payout destination was used',
      heading: 'New payout destination',
      intro: `Hi ${name}, a payout was just requested on your account to a different destination from your last one. If this wasn't you, contact support immediately so we can stop it, and change your password.`,
      ctaLabel: 'Contact Support',
      ctaHref: `${env.CLIENT_URL}/support`,
    });
  }

  if (kind === 'welcome') {
    return renderEmailLayout({
      preheader: 'Welcome to FundedNest',
      heading: 'Welcome to FundedNest',
      intro: `Hi ${name}, your account is set up. From your dashboard you can purchase a challenge, track your rules in real time, and request payouts once you're funded.`,
      ctaLabel: 'Go to Dashboard',
      ctaHref: `${env.CLIENT_URL}/dashboard`,
    });
  }

  if (kind === 'password_changed') {
    return renderEmailLayout({
      preheader: 'Your password was changed',
      heading: 'Your password was changed',
      intro: `Hi ${name}, this confirms your FundedNest password was just changed. If this wasn't you, contact support immediately — every other device has been kept signed in, so act quickly.`,
      ctaLabel: 'Contact Support',
      ctaHref: `${env.CLIENT_URL}/support`,
    });
  }

  if (kind === 'password_reset_completed') {
    return renderEmailLayout({
      preheader: 'Your password was reset',
      heading: 'Your password was reset',
      intro: `Hi ${name}, your FundedNest password was just reset and every device has been signed out for your security. If this wasn't you, contact support immediately.`,
      ctaLabel: 'Contact Support',
      ctaHref: `${env.CLIENT_URL}/support`,
    });
  }

  if (kind === 'two_factor_enabled') {
    return renderEmailLayout({
      preheader: 'Two-factor authentication enabled',
      heading: 'Two-factor authentication enabled',
      intro: `Hi ${name}, two-factor authentication is now required on every sign-in to your account. If you didn't make this change, contact support immediately.`,
      ctaLabel: 'Go to Dashboard',
      ctaHref: `${env.CLIENT_URL}/dashboard/settings`,
    });
  }

  if (kind === 'two_factor_disabled') {
    return renderEmailLayout({
      preheader: 'Two-factor authentication disabled',
      heading: 'Two-factor authentication disabled',
      intro: `Hi ${name}, two-factor authentication has been turned off for your account. If you didn't make this change, contact support immediately and re-enable it.`,
      ctaLabel: 'Contact Support',
      ctaHref: `${env.CLIENT_URL}/support`,
    });
  }

  if (kind === 'suspended') {
    return renderEmailLayout({
      preheader: 'Your account has been suspended',
      heading: 'Your account has been suspended',
      intro: `Hi ${name}, your account has been suspended: ${data.reason ?? 'a security review is required.'} Only an admin can reactivate it — please contact support.`,
      sections: data.reason ? [{ label: 'REASON', tone: 'danger', body: data.reason }] : undefined,
      ctaLabel: 'Contact Support',
      ctaHref: `${env.CLIENT_URL}/support`,
    });
  }

  return renderEmailLayout({
    preheader: 'Your account is active again',
    heading: 'Your account is active again',
    intro: `Hi ${name}, good news — your account has been reactivated and you can sign in normally.`,
    ctaLabel: 'Go to Dashboard',
    ctaHref: `${env.CLIENT_URL}/dashboard`,
  });
}
