import { Queue } from 'bullmq';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { redisConnectionOptions } from '../../config/redis';

export const EMAIL_QUEUE_NAME = 'email';

export interface EmailAttachment {
  filename: string;
  /** Base64-encoded file bytes - BullMQ serializes job data as JSON, which can't carry a raw Buffer. */
  contentBase64: string;
  contentType?: string;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  attachments?: EmailAttachment[];
}

export const emailQueue = new Queue<SendEmailInput>(EMAIL_QUEUE_NAME, { connection: redisConnectionOptions });

export const EmailService = {
  async send(input: SendEmailInput): Promise<void> {
    if (!env.SMTP_HOST) {
      logger.warn({ to: input.to, subject: input.subject }, 'SMTP not configured — email not sent (dev no-op)');
      return;
    }

    // Enqueued rather than sent inline so a transient SMTP failure (or, as
    // happened in production, the mailbox tripping its provider's daily
    // send quota) gets retried with backoff by email.worker.ts instead of
    // silently dropping a customer-facing email forever - the previous
    // fire-and-forget send() caught its own errors and just logged them.
    await emailQueue.add('send', input, {
      attempts: 5,
      backoff: { type: 'exponential', delay: 60_000 }, // 1m, 2m, 4m, 8m, 16m
      removeOnComplete: { age: 24 * 60 * 60 },
      removeOnFail: { age: 7 * 24 * 60 * 60 },
    });
  },
};
