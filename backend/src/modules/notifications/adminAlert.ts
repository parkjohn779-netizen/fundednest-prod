import { NotificationService } from './notification.service';
import { logger } from '../../config/logger';
import { env } from '../../config/env';
import { captureMessage } from '../../config/sentry';

export type AlertSeverity = 'low' | 'medium' | 'high' | 'critical';

/**
 * Surfaces a system-level alert (market-data outage, boot failure, etc.) on
 * the shared admin dashboard - not about any particular trader, so this
 * creates an admin-audience Notification with no subject userId.
 *
 * This used to also email every staff account, but that channel silently
 * exhausted the mailbox's daily SMTP send quota in production (repeated
 * fraud-review alerts firing on every 15-minute sweep) and took every other
 * transactional email down behind it. High and critical alerts also go to
 * Sentry and to ALERT_WEBHOOK_URL (Slack or similar), because an outage needs
 * to reach someone who isn't looking at the dashboard.
 */
export async function notifyAdmins(data: { title: string; message: string; severity: AlertSeverity; link?: string }): Promise<void> {
  try {
    await NotificationService.create({
      audience: 'admin',
      category: 'risk_alert',
      title: `[${data.severity.toUpperCase()}] ${data.title}`,
      message: data.message,
      link: data.link,
    });
  } catch (err) {
    // Must never take down the code path that triggered it (a market-data
    // health check, the boot sequence).
    logger.error({ err }, 'Failed to create admin alert notification');
  }

  if (data.severity === 'high' || data.severity === 'critical') {
    captureMessage(`${data.title}: ${data.message}`, data.severity === 'critical' ? 'fatal' : 'error');
    await sendToAlertWebhook(`[${data.severity.toUpperCase()}] ${data.title}: ${data.message}`);
  }
}

async function sendToAlertWebhook(text: string): Promise<void> {
  if (!env.ALERT_WEBHOOK_URL) return;
  try {
    await fetch(env.ALERT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    logger.error({ err }, 'Failed to deliver alert to webhook');
  }
}
