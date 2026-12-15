import { once } from 'node:events';
import { isRestrictedBootstrap } from '../../config/deployment-mode';
import { relayNotifications } from './notification-outbox';
import { randomUUID } from 'node:crypto';
import { StorageService } from '../storage/storage.service';
import { archiveEvidence } from '../visitors/archive-evidence';
import { mailConfigured } from '../../common/mail/transport';
import { createServer } from 'node:http';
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

const queueReady = new Map<string, number>();

async function poll(queueUrl: string, handler: (m: any) => Promise<void>, signal: AbortSignal) {
  while (!signal.aborted) {
    let out: any;
    try {
      out = await sqs.send(new ReceiveMessageCommand({
        QueueUrl: queueUrl, MaxNumberOfMessages: 1, WaitTimeSeconds: 20,
        MessageAttributeNames: ['All'],
      }), { abortSignal: signal });
      queueReady.set(queueUrl, Date.now());
    } catch (e) {
      // Queue may not exist yet (localstack just started) or SQS is briefly
      // down: back off and retry instead of crashing the worker.
      if (signal.aborted) break;
      logger.error({ errorType: (e as Error).name }, 'worker.poll.retry');
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }
    for (const m of out.Messages ?? []) {
      try {
        const body = JSON.parse(m.Body!);
        const eventId = body.eventId ?? (body.mail?.messageId ? `ses:${body.eventType}:${body.mail.messageId}` : m.MessageId);
        if (typeof eventId !== 'string' || eventId.length > 160) throw new Error('Invalid message identifier');
        const key = `worker:processed:${eventId}`;
        if (await redis.get(key) !== '1') {
          const claim = randomUUID();
          if (!await redis.set(key, claim, 'EX', 180, 'NX')) continue;
          try {
            await handler(body);
            const completed = await redis.eval(
              "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('SET', KEYS[1], '1', 'EX', 604800) end",
              1, key, claim,
            );
            if (!completed) continue;
          } catch (error) {
            await redis.eval(
              "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end",
              1, key, claim,
            );
            throw error;
          }
        }
        await sqs.send(new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: m.ReceiptHandle! }));
      } catch (e) {
        logger.error({ errorType: (e as Error).name }, 'worker.handler.failed');
        // Not deleting: message becomes visible again after the visibility timeout,
        // eventually draining to the DLQ.
      }
    }
  }
}

export async function runWorker() {
  const enabled = mailConfigured();
  if (!enabled) logger.warn('worker.mail.unconfigured');
  const shutdown = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => shutdown.abort());
  await datasource.initialize();
  const restricted = isRestrictedBootstrap();
  const queues = restricted ? [] : [process.env.SQS_NOTIFICATIONS_URL!, process.env.SQS_JOBS_URL!];
  const mailEvents = process.env.SQS_SES_EVENTS_URL;
  if (mailEvents) queues.push(mailEvents);
  const health = createServer(async (req, res) => {
    if (req.url !== '/health') { res.writeHead(404).end(); return; }
    try {
      await Promise.all([datasource.query('SELECT 1'), redis.ping()]);
      const healthy = !shutdown.signal.aborted && queues.every(url => Date.now() - (queueReady.get(url) ?? 0) < 65_000);
      res.writeHead(healthy ? 200 : 503).end();
    } catch {
      res.writeHead(503).end();
    }
  }).listen(3001, '127.0.0.1');
  if (restricted) {
    if (!shutdown.signal.aborted) await once(shutdown.signal, 'abort');
    health.close();
    sqs.destroy();
    redis.disconnect();
    await datasource.destroy();
    return;
  }
  const send = enabled ? createVisitorMailer(datasource) : undefined;
  const dispatch = (event: { type: string; eventId: string; payload: { visitId: string; qrToken?: string; stepId?: string } }) => {
    if (event.type === 'invite.send' || event.type === 'checkin.notify' || event.type === 'checkout.notify' || event.type === 'approval.remind') {
      if (!send) return Promise.reject(new Error('A mail provider is required for visitor mail'));
      return send(event.type, event.payload, event.eventId);
    }
    return Promise.resolve();
  };
  const storage = new StorageService();
  await Promise.all([
    ...(mailEvents ? [poll(mailEvents, async event => {
      const type = event.eventType;
      if (!['Delivery', 'Bounce', 'Complaint'].includes(type)) throw new Error('Unexpected SES event');
      const providerId = event.mail?.messageId;
      if (typeof providerId !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(providerId)) {
        throw new Error('Invalid SES outcome message identifier');
      }
      const result = await datasource.query(`INSERT INTO mail_provider_outcomes (provider_message_id,event_type)
        VALUES (?,?) ON DUPLICATE KEY UPDATE recorded_at=recorded_at`, [providerId, type]);
      if (result.affectedRows === 1) logger.info({ eventType: type }, 'ses.outcome');
    }, shutdown.signal)] : []),
    ...(storage.enabled ? [archiveEvidence(datasource, storage, shutdown.signal)] : []),
    relayNotifications(datasource, sqs, process.env.SQS_NOTIFICATIONS_URL!, shutdown.signal),
    poll(process.env.SQS_NOTIFICATIONS_URL!, dispatch, shutdown.signal),
    poll(process.env.SQS_JOBS_URL!, dispatch, shutdown.signal),
    ...(enabled ? [runVisitorPassDelivery(datasource, shutdown.signal)] : []),
  ]);
  health.close();
  sqs.destroy();
  redis.disconnect();
  await datasource.destroy();
}
