import { Worker, Job } from 'bullmq';
import nodemailer, { Transporter } from 'nodemailer';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { redisConnectionOptions } from '../../config/redis';
import { EMAIL_QUEUE_NAME, SendEmailInput } from './email.service';

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

export function startEmailWorker(): Worker<SendEmailInput> {
  const worker = new Worker<SendEmailInput>(
    EMAIL_QUEUE_NAME,
    async (job: Job<SendEmailInput>) => {
      const { to, subject, html, attachments } = job.data;
      // Letting this throw on failure (instead of catching it here) is what
      // makes BullMQ retry the job per the attempts/backoff set in
      // email.service.ts - only a permanently-failed job (all attempts
      // exhausted) should be logged as an actual loss, via the 'failed'
      // listener below.
      await getTransporter().sendMail({
        from: env.EMAIL_FROM,
        to,
        subject,
        html,
        attachments: attachments?.map((a) => ({
          filename: a.filename,
          content: Buffer.from(a.contentBase64, 'base64'),
          contentType: a.contentType,
        })),
      });
    },
    { connection: redisConnectionOptions },
  );

  worker.on('failed', (job, err) => {
    const isLastAttempt = !job || job.attemptsMade >= (job.opts.attempts ?? 1);
    const log = isLastAttempt ? logger.error.bind(logger) : logger.warn.bind(logger);
    log({ err, to: job?.data.to, subject: job?.data.subject, attemptsMade: job?.attemptsMade }, isLastAttempt ? 'Email permanently failed to send after all retries' : 'Email send attempt failed, will retry');
  });

  return worker;
}
