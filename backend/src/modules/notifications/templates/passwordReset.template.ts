import { renderEmailLayout } from './emailLayout';

export function renderPasswordResetEmail(data: { resetLink: string; expiresInMinutes: number }): string {
  return renderEmailLayout({
    preheader: 'Reset your FundedNest password — this link expires soon.',
    heading: 'Reset your password',
    intro:
      `We received a request to reset the password on your FundedNest account. Click below to choose a new one — ` +
      `this link expires in ${data.expiresInMinutes} minutes and can only be used once. If you didn't request this, you can safely ignore this email; your password won't change.`,
    ctaLabel: 'Reset Password',
    ctaHref: data.resetLink,
  });
}
