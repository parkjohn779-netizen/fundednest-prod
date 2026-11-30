import { env } from '../../../config/env';

/**
 * Every text value rendered into these templates ultimately reaches this
 * function before being interpolated into HTML - traderName (from
 * user.fullName, set at registration with only a length cap), breach
 * evidence, and admin-authored rejection/reason text all flow through
 * here. Today that only ever renders back into the same user's own inbox
 * (never cross-user), but nothing stops a future template reuse from
 * changing that, so this is applied everywhere unconditionally rather
 * than only where a bug bounty would currently find it exploitable.
 */
function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export interface EmailSection {
  label: string;
  /** Left-border/label accent color - 'danger' for a rejection reason or breach evidence, 'accent' (default) for everything else. */
  tone?: 'accent' | 'danger';
  /** Label/value rows, rendered as a small table - use for structured data (amounts, account numbers). */
  rows?: { label: string; value: string }[];
  /** Free-text prose instead of rows - use for a rejection reason or other sentence-shaped content that doesn't fit a label/value pair. */
  body?: string;
}

const SECTION_TONE_COLOR: Record<NonNullable<EmailSection['tone']>, string> = {
  accent: '#818cf8',
  danger: '#dc2626',
};

function renderSection(section: EmailSection): string {
  const borderColor = SECTION_TONE_COLOR[section.tone ?? 'accent'];
  const content = section.body
    ? `<p style="margin:0;color:#e8eaf0;font-size:13px;line-height:1.6;font-family:Helvetica,Arial,sans-serif;">${escapeHtml(section.body)}</p>`
    : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            ${(section.rows ?? [])
              .map(
                (r, i) => `
            <tr>
              <td style="padding:${i === 0 ? '0' : '6px 0 0'} 0;color:#a7adc0;font-size:13px;font-family:Helvetica,Arial,sans-serif;" width="55%">${escapeHtml(r.label)}</td>
              <td style="padding:${i === 0 ? '0' : '6px 0 0'} 0;color:#ffffff;font-size:13px;font-weight:600;text-align:right;font-family:'SFMono-Regular',Consolas,monospace;">${escapeHtml(r.value)}</td>
            </tr>`,
              )
              .join('')}
          </table>`;

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#161e2e;border-radius:10px;border-left:3px solid ${borderColor};margin-bottom:16px;">
      <tr>
        <td style="padding:16px 18px;">
          <p style="margin:0 0 10px;color:#7c8195;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;font-family:Helvetica,Arial,sans-serif;">${escapeHtml(section.label)}</p>
          ${content}
        </td>
      </tr>
    </table>`;
}

/**
 * Shared dark-branded email shell used by every transactional email - keeps
 * every send visually consistent. Every surface is a solid colour set both
 * as a bgcolor attribute (Outlook) and inline CSS (everything else).
 */
export function renderEmailLayout(opts: {
  heading: string;
  intro: string;
  sections?: EmailSection[];
  ctaLabel?: string;
  ctaHref?: string;
  preheader?: string;
}): string {
  const supportLink = `${env.CLIENT_URL}/support`;

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark" />
  <title>FundedNest</title>
</head>
<body style="margin:0;padding:0;background-color:#0b0f19;font-family:Helvetica,Arial,sans-serif;">
  ${opts.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(opts.preheader)}</div>` : ''}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0b0f19;padding:40px 16px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background-color:#111827;border-radius:16px;overflow:hidden;border:1px solid #1f2937;">
        <tr>
          <td bgcolor="#111827" style="background-color:#111827;padding:24px 32px;border-bottom:1px solid #1f2937;">
            <img src="${env.CLIENT_URL}/logo.png" width="140" height="18" alt="FundedNest" style="display:block;width:140px;height:18px;border:0;color:#64748b;font-size:16px;font-weight:700;font-family:Helvetica,Arial,sans-serif;" />
          </td>
        </tr>
        <tr>
          <td style="padding:36px 32px 32px;color:#e8eaf0;">
            <h1 style="font-size:21px;line-height:1.3;margin:0 0 14px;color:#ffffff;font-family:Helvetica,Arial,sans-serif;font-weight:700;">${escapeHtml(opts.heading)}</h1>
            <p style="font-size:14px;line-height:1.65;color:#a7adc0;margin:0 0 26px;font-family:Helvetica,Arial,sans-serif;">${escapeHtml(opts.intro)}</p>

            ${(opts.sections ?? []).map(renderSection).join('')}

            ${
              opts.ctaHref
                ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:${(opts.sections ?? []).length ? '10' : '4'}px;">
              <tr><td bgcolor="#4f46e5" style="background-color:#4f46e5;border-radius:9px;">
                <a href="${escapeHtml(opts.ctaHref)}" style="display:inline-block;color:#ffffff;font-weight:700;padding:13px 30px;text-decoration:none;font-size:14px;font-family:Helvetica,Arial,sans-serif;">${escapeHtml(opts.ctaLabel ?? 'Go to Dashboard')}</a>
              </td></tr>
            </table>`
                : ''
            }

            <p style="font-size:12px;line-height:1.6;color:#7c8195;margin-top:30px;padding-top:22px;border-top:1px solid #1f2937;font-family:Helvetica,Arial,sans-serif;">
              Need help? Visit <a href="${supportLink}" style="color:#818cf8;text-decoration:none;">${supportLink}</a> or reply to this email — a real person reads every message.
            </p>
          </td>
        </tr>
      </table>
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;">
        <tr><td align="center" style="padding-top:22px;">
          <p style="color:#4b4f5e;font-size:11px;line-height:1.6;margin:0;font-family:Helvetica,Arial,sans-serif;">
            © ${new Date().getFullYear()} FundedNest. All rights reserved.<br />
            Trading involves risk. Evaluation accounts do not involve real capital until funded.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
