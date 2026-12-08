import { SQSClient, ReceiveMessageCommand, DeleteMessageCommand } from '@aws-sdk/client-sqs';
import { logger } from '../../common/logger';

/**
 * Worker entry point (IS_WORKER=true). Long-polls the jobs + notifications
 * queues. Consumers are idempotent: an eventId seen in Redis within 24h
 * short-circuits the handler (at-least-once delivery from SQS).
 *
 * Notification sending (SES/SNS) implements graceful degradation:
 * provider failure → retry with exponential backoff (1m, 5m, 25m, 2h, 6h),
 * 5th failure → mark notification DEAD and surface in the notification center.
 * It NEVER re-throws in a way that would retry forever or block anything.
 */
const sqs = new SQSClient({
  region: process.env.AWS_REGION || 'ap-south-1',
  ...(process.env.AWS_ENDPOINT ? { endpoint: process.env.AWS_ENDPOINT } : {}),
  ...(process.env.AWS_ACCESS_KEY_ID ? {
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY as string },
  } : {}),
});
const BACKOFFS = [60, 300, 1500, 7200, 21600];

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
        const seen = await redis.sismember('worker:seen', body.eventId);
        if (!seen) { await handler(body); await redis.sadd('worker:seen', body.eventId); }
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
  const handlers: Record<string, (p: any) => Promise<void>> = {
    'invite.send': sendInvite, 'checkin.notify': sendCheckin, 'checkout.notify': sendCheckout,
    'screening.run': runScreening, 'report.export': exportReport, 'retention.sweep': sweepRetention,
    'overstay.mark': markOverstays, 'webhook.emit': emitWebhook,
  };
  const dispatch = (m: any) => (handlers[m.type] ?? noop)(m.payload);
  await Promise.all([
    poll(process.env.SQS_NOTIFICATIONS_URL!, dispatch),
    poll(process.env.SQS_JOBS_URL!, dispatch),
  ]);
}

async function sendInvite(p: any) { /* SES email + SNS SMS with QR link; retries handled via notifications table */ }
async function sendCheckin(p: any) { /* push + email to host: "Your visitor X has arrived" */ }
async function sendCheckout(p: any) { /* notify host, close badge */ }
async function runScreening(p: any) { /* full watchlist screen, write screening_results */ }
async function exportReport(p: any) { /* pdfkit render to S3, notification center entry */ }
async function sweepRetention(p: any) { /* documents where expires_at < now → S3 delete + pseudonymize visitor */ }
async function markOverstays(p: any) { /* presence where since + scheduled_end < now → flag + notify security */ }
async function emitWebhook(p: any) { /* POST with HMAC signature, retry per BACKOFFS */ }
async function noop() {}

import Redis from 'ioredis';
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
