import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createMailTransport, mailConfigured, verifiedSender } from '../../common/mail/transport';
import { renderEmail } from '../../common/mail/templates';
import { logger } from '../../common/logger';
import { issueSetupLink, welcomeLinkMinutes } from '../auth/reset-link';

export type WelcomeStatus = 'sent' | 'queued' | 'failed';

@Injectable()
export class WelcomeMailer {
  constructor(private readonly db: DataSource) {}

  /** Sends the welcome email with a one-time password setup link. Never throws; resolves false on any failure. */
  async send(id: string, name: string, email: string): Promise<boolean> {
    try {
      if (!mailConfigured() || (!process.env.VISITOR_MAIL_FROM && process.env.NODE_ENV !== 'production')) {
        throw Object.assign(new Error(), { code: 'SMTP_NOT_CONFIGURED' });
      }
      const link = await issueSetupLink(this.db, id, welcomeLinkMinutes());
      const content = renderEmail({
        title: 'Welcome to HATSOFF', salutation: 'Greeting from HATSOFF Team,', greeting: `Hi ${name},`,
        paragraphs: [`Your HATSOFF Visitor Management account (${email}) is ready.`],
        action: { label: 'Set your password', url: link },
      });
      const result = await createMailTransport().sendMail({
        from: verifiedSender(), to: email, subject: 'Welcome to Hatsoff Visitor Management System', ...content,
      });
      if (!result.accepted.length) throw Object.assign(new Error(), { code: 'SMTP_RECIPIENT_REJECTED' });
      return true;
    } catch (error) {
      const code = (error as { code?: string })?.code;
      logger.warn({ employeeId: id, code: typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code : 'SMTP_FAILURE' }, 'employee.welcome_email_failed');
      return false;
    }
  }

  /**
   * Sends welcome emails in the background with bounded concurrency so a bulk import returns immediately.
   * Failures are logged per employee and never affect the already-created accounts.
   */
  sendInBackground(employees: { id: string; name: string; email: string }[], concurrency = 5) {
    void (async () => {
      for (let index = 0; index < employees.length; index += concurrency) {
        await Promise.all(employees.slice(index, index + concurrency).map(item => this.send(item.id, item.name, item.email)));
      }
    })().catch(() => logger.error('employee.welcome_batch_failed'));
  }
}
