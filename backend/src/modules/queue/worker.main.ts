import { SQSClient, ReceiveMessageCommand, DeleteMessageCommand } from '@aws-sdk/client-sqs';
import { logger } from '../../common/logger';

import Redis from 'ioredis';
import datasource from '../../config/data-source';
import { runVisitorPassDelivery } from './pass-email';
import { createVisitorMailer } from './visitor-mail';

// Delete an SQS job only after handling it. Failures can be delivered again by SQS.
const sqs = new SQSClient({
  region: process.env.AWS_REGION || 'ap-south-1',
  ...(process.env.AWS_ENDPOINT ? { endpoint: process.env.AWS_ENDPOINT } : {}),
  ...(process.env.AWS_ACCESS_KEY_ID ? {
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY as string },
  } : {}),
});
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

async function poll(queueUrl: string, handler: (m: any) => Promise<void>) {
  while (true) {
    let out: any;
    try {
      out = await sqs.send(new ReceiveMessageCommand({
        QueueUrl: queueUrl, MaxNumberOfMessages: 10, WaitTimeSeconds: 20,
        MessageAttributeNames: ['All'],
      }));
    } catch (e) {
      // Queue may not exist yet (localstack just started) or SQS is briefly
      // down: back off and retry instead of crashing the worker.
      logger.error({ err: (e as Error).message }, 'worker.poll.retry');
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }
    for (const m of out.Messages ?? []) {
      try {
        const body = JSON.parse(m.Body!);
        const prior = await redis.get(`worker:processed:${body.eventId}`);
        if (!prior) {
          await handler(body);
          await redis.set(`worker:processed:${body.eventId}`, '1', 'EX', 7 * 86400);
        }
        await sqs.send(new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: m.ReceiptHandle! }));
      } catch (e) {
        logger.error({ err: (e as Error).message }, 'worker.handler.failed');
        // Not deleting: message becomes visible again after the visibility timeout,
        // eventually draining to the DLQ.
      }
    }
  }
}

export async function runWorker() {
  const smtp = process.env.SMTP_URL;
  if (!smtp) logger.warn('worker.smtp.unconfigured');
  await datasource.initialize();
  const send = smtp ? createVisitorMailer(datasource, smtp) : undefined;
  const dispatch = (event: { type: string; eventId: string; payload: { visitId: string; qrToken?: string; stepId?: string } }) => {
    if (event.type === 'invite.send' || event.type === 'checkin.notify' || event.type === 'checkout.notify' || event.type === 'approval.remind') {
      if (!send) return Promise.reject(new Error('SMTP_URL is required for visitor mail'));
      return send(event.type, event.payload, event.eventId);
    }
    return Promise.resolve();
  };
  await Promise.all([
    poll(process.env.SQS_NOTIFICATIONS_URL!, dispatch),
    poll(process.env.SQS_JOBS_URL!, dispatch),
    ...(smtp ? [runVisitorPassDelivery(datasource, smtp)] : []),
  ]);
}
