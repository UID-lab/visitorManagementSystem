import { Injectable } from '@nestjs/common';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';

/**
 * Thin SQS producer. Every message carries an eventId (idempotency key),
 * a type, and a compact payload. DLQs are configured on the queues (infra).
 */
export type JobType =
  | 'invite.send' | 'checkin.notify' | 'checkout.notify' | 'approval.remind'
  | 'screening.run' | 'badge.render' | 'report.export'
  | 'retention.sweep' | 'overstay.mark' | 'webhook.emit';

@Injectable()
export class QueueProducer {
  private sqs = new SQSClient({
    region: process.env.AWS_REGION || 'ap-south-1',
    ...(process.env.AWS_ENDPOINT ? { endpoint: process.env.AWS_ENDPOINT } : {}),
    ...(process.env.AWS_ACCESS_KEY_ID ? {
      credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY as string },
    } : {}),
  });
  private notificationsUrl = process.env.SQS_NOTIFICATIONS_URL!;
  private jobsUrl = process.env.SQS_JOBS_URL!;

  private async send(queueUrl: string, type: string, payload: object, delaySeconds = 0) {
    const id = crypto.randomUUID();
    await this.sqs.send(new SendMessageCommand({
      QueueUrl: queueUrl, DelaySeconds: delaySeconds,
      MessageBody: JSON.stringify({ eventId: id, type, payload, ts: Date.now() }),
      MessageAttributes: { type: { DataType: 'String', StringValue: type } },
    }));
    return id;
  }

  enqueueInvite(visitId: string, qrToken: string) { return this.send(this.notificationsUrl, 'invite.send', { visitId, qrToken }); }
  enqueueCheckInNotification(visitId: string, hostUserId: string, visitorName: string, branchId: string) {
    return this.send(this.notificationsUrl, 'checkin.notify', { visitId, hostUserId, visitorName, branchId });
  }
  enqueueCheckOutNotification(visitId: string) { return this.send(this.notificationsUrl, 'checkout.notify', { visitId }); }
  enqueueApprovalReminder(visitId: string, stepId: string) {
    return this.send(this.notificationsUrl, 'approval.remind', { visitId, stepId });
  }
  enqueueScreening(visitId: string) { return this.send(this.jobsUrl, 'screening.run', { visitId }); }
  enqueueReport(job: object) { return this.send(this.jobsUrl, 'report.export', job, 0); }
  enqueueWebhook(event: string, payload: object) { return this.send(this.jobsUrl, 'webhook.emit', { event, payload }); }
}

import * as crypto from 'crypto';
