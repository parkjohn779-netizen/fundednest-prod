import { AdLead } from '../../models/AdLead';
import { NotificationService } from '../notifications/notification.service';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { usdCompact } from '../../common/utils/format';

interface SubmitAdLeadInput {
  name: string;
  mobile: string;
  email: string;
  accountType: 'one_step' | 'two_step' | 'instant_funding';
  accountSize: number;
  country: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  fbclid?: string;
}

const ACCOUNT_TYPE_LABEL: Record<SubmitAdLeadInput['accountType'], string> = {
  one_step: 'One Step',
  two_step: 'Two Step',
  instant_funding: 'Instant Funding',
};

// Bounds the Pabbly call so a slow or hanging webhook can't stall the
// visitor's form submission - mirrors the timeout used for outbound webhook
// delivery elsewhere (webhookDelivery.service.ts).
const PABBLY_TIMEOUT_MS = 8_000;

export const LeadsService = {
  async submitAdLead(input: SubmitAdLeadInput) {
    const lead = await AdLead.create(input);

    await NotificationService.create({
      audience: 'admin',
      category: 'system',
      title: 'New ad lead',
      message: `${input.name} (${input.email}) — ${ACCOUNT_TYPE_LABEL[input.accountType]}, ${usdCompact(input.accountSize)}, ${input.country}`,
    });

    // Best-effort forward to Pabbly Connect (-> Google Sheets). The lead is
    // already durably saved above, so a Pabbly outage or misconfiguration
    // must never fail the visitor's submission or lose a paid-ad lead.
    if (env.PABBLY_ADS_WEBHOOK_URL) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), PABBLY_TIMEOUT_MS);
      try {
        const res = await fetch(env.PABBLY_ADS_WEBHOOK_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: input.name,
            mobile: input.mobile,
            email: input.email,
            accountType: ACCOUNT_TYPE_LABEL[input.accountType],
            accountSize: input.accountSize,
            country: input.country,
            utmSource: input.utmSource ?? '',
            utmMedium: input.utmMedium ?? '',
            utmCampaign: input.utmCampaign ?? '',
            fbclid: input.fbclid ?? '',
            submittedAt: lead.createdAt.toISOString(),
          }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Pabbly webhook responded with ${res.status}`);
        await AdLead.updateOne({ _id: lead._id }, { $set: { forwardedToSheet: true } });
      } catch (err) {
        logger.error({ err, leadId: String(lead._id) }, 'Failed to forward ad lead to Pabbly Connect');
      } finally {
        clearTimeout(timeout);
      }
    }

    return lead;
  },
};
