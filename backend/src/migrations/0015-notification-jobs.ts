import type { MigrationInterface, QueryRunner } from 'typeorm';

export class NotificationJobs1735689600014 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS notification_outbox (
      id CHAR(36) PRIMARY KEY,
      job_type VARCHAR(40) NOT NULL,
      visit_id VARCHAR(64) NOT NULL,
      step_id VARCHAR(64) NULL,
      attempts INT UNSIGNED NOT NULL DEFAULT 0,
      next_attempt_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      published_at DATETIME(6) NULL,
      INDEX ix_notification_outbox_pending (published_at, next_attempt_at, id)
    ) ENGINE=InnoDB`);
    await db.query(`CREATE TABLE IF NOT EXISTS notification_delivery_receipts (
      receipt_key CHAR(64) PRIMARY KEY,
      provider_ref VARCHAR(255) NULL,
      accepted_at DATETIME(6) NULL
    ) ENGINE=InnoDB`);
    await db.query(`CREATE TABLE IF NOT EXISTS mail_provider_outcomes (
      provider_message_id VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_type ENUM('Delivery','Bounce','Complaint') NOT NULL,
      recorded_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      PRIMARY KEY (provider_message_id, event_type)
    ) ENGINE=InnoDB`);
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
