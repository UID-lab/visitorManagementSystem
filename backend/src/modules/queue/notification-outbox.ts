import { setTimeout as delay } from 'node:timers/promises';
import type { DataSource } from 'typeorm';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { logger } from '../../common/logger';

export async function relayNotifications(db: DataSource, sqs: SQSClient, queueUrl: string, signal: AbortSignal) {
  while (!signal.aborted) {
    let worked = false;
    try {
      worked = await db.transaction(async em => {
        const [job] = await em.query(`SELECT id, job_type, visit_id, step_id, attempts FROM notification_outbox
          WHERE published_at IS NULL AND next_attempt_at <= NOW(6)
          ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`);
        if (!job || signal.aborted) return false;
        try {
          await sqs.send(new SendMessageCommand({
            QueueUrl: queueUrl,
            MessageBody: JSON.stringify({
              eventId: job.id,
              type: job.job_type,
              payload: { visitId: job.visit_id, ...(job.step_id ? { stepId: job.step_id } : {}) },
            }),
          }), { abortSignal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) });
        } catch {
          const attempts = Number(job.attempts) + 1;
          await em.query(`UPDATE notification_outbox SET attempts=?, next_attempt_at=TIMESTAMPADD(SECOND,?,NOW(6)) WHERE id=?`,
            [attempts, Math.min(3600, 15 * 2 ** Math.min(attempts, 8)), job.id]);
          logger.warn({ attempts }, 'notification.publish_retry');
          return true;
        }
        await em.query('UPDATE notification_outbox SET published_at=NOW(6) WHERE id=?', [job.id]);
        return true;
      });
    } catch {
      logger.error('notification.outbox_failed');
    }
    if (!worked) await delay(1500, undefined, { signal }).catch(() => undefined);
  }
}
