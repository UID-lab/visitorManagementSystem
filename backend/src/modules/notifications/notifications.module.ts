import { Module } from '@nestjs/common';

// Notifications center: outbox table (notifications), in-app feed,
// outbound webhooks with HMAC signing, retry policies.
@Module({})
export class NotificationsModule {}
