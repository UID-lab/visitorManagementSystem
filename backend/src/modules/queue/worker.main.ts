import { once } from 'node:events';
import { isRestrictedBootstrap } from '../../config/deployment-mode';
import { relayNotifications } from './notification-outbox';
import { randomUUID } from 'node:crypto';
import { StorageService } from '../storage/storage.service';
import { archiveEvidence } from '../visitors/archive-evidence';
import { mailConfigured, mailErrorDetails } from '../../common/mail/transport';
import { createServer } from 'node:http';
import { SQSClient, ReceiveMessageCommand, DeleteMessageCommand } from '@aws-sdk/client-sqs';
import { logger } from '../../common/logger';

import Redis from 'ioredis';
import datasource from '../../config/data-source';
import { runVisitorPassDelivery } from './pass-email';
import { createVisitorMailer } from './visitor-mail';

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
        logger.error({ errorType: (e as Error).name, ...mailErrorDetails(e) }, 'worker.handler.failed');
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
    if (req.url === '/health/live') {
      res.writeHead(shutdown.signal.aborted ? 503 : 200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ status: shutdown.signal.aborted ? 'stopping' : 'ok' }));
      return;
    }
    if (req.url !== '/health/ready' && req.url !== '/health') {
      res.writeHead(404).end();
      return;
    }
    try {
      await Promise.all([datasource.query('SELECT 1'), redis.ping()]);
      // Informational only: undeliverable visitor passes in the last day. Never affects readiness.
      const [dead] = await datasource.query(`SELECT COUNT(*) AS total FROM notifications WHERE status='DEAD'
        AND provider_ref IS NULL AND template LIKE 'VISITOR_PASS_%' AND next_retry_at >= NOW(6) - INTERVAL 1 DAY`).catch(() => [{ total: null }]);
      const staleQueue = queues.some(url => Date.now() - (queueReady.get(url) ?? 0) >= 65_000);
      const ready = !shutdown.signal.aborted && !staleQueue;
      res.writeHead(ready ? 200 : 503, { 'content-type': 'application/json' })
        .end(JSON.stringify({ status: ready ? 'ok' : 'error', checks: {
          database: 'ok', redis: 'ok', queues: staleQueue ? 'stale' : 'ok',
        }, deadVisitorPasses24h: dead?.total === null || dead?.total === undefined ? null : Number(dead.total) }));
    } catch (error) {
      logger.warn({ event: 'worker.health.failed', errorType: error instanceof Error ? error.name : 'UnknownError' });
      res.writeHead(503, { 'content-type': 'application/json' })
        .end(JSON.stringify({ status: 'error', dependency: 'unavailable' }));
    }
  });
  await new Promise<void>((resolve, reject) => {
    health.once('error', reject);
    health.listen(3001, '0.0.0.0', resolve);
  });
  logger.info({ event: 'worker.health.started', port: 3001 }, 'Worker health endpoint started');

  if (restricted) {
    if (!shutdown.signal.aborted) await once(shutdown.signal, 'abort');
  } else {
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
  }

  health.close();
  sqs.destroy();
  redis.disconnect();
  await datasource.destroy();
}
