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
    return (await this.attempt(id, name, email)).sent;
  }

  private async attempt(id: string, name: string, email: string): Promise<{ sent: boolean; permanent: boolean }> {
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
      return { sent: true, permanent: false };
    } catch (error) {
      const code = (error as { code?: string })?.code;
      logger.warn({ employeeId: id, code: typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code : 'SMTP_FAILURE' }, 'employee.welcome_email_failed');
      // Configuration problems and rejected recipients will not succeed on a retry.
      return { sent: false, permanent: code === 'SMTP_NOT_CONFIGURED' || code === 'SMTP_RECIPIENT_REJECTED' };
    }
  }

  /** Retries transient delivery failures (throttling, connection resets) with a short backoff. */
  async sendWithRetry(id: string, name: string, email: string, attempts = 3, delayMs = 500): Promise<boolean> {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const outcome = await this.attempt(id, name, email);
      if (outcome.sent) return true;
      if (outcome.permanent || attempt === attempts) return false;
      await new Promise(resolve => setTimeout(resolve, delayMs * attempt));
    }
    return false;
  }

  /**
   * Sends one welcome email per employee with bounded concurrency and per-employee retries, and reports the real
   * outcome for each so a bulk import never claims delivery it cannot confirm. Never throws.
   */
  async sendAll(employees: { id: string; name: string; email: string }[], concurrency = 5): Promise<Map<string, boolean>> {
    const outcomes = new Map<string, boolean>();
    for (let index = 0; index < employees.length; index += concurrency) {
      await Promise.all(employees.slice(index, index + concurrency).map(async item => {
        outcomes.set(item.id, await this.sendWithRetry(item.id, item.name, item.email).catch(() => false));
      }));
    }
    return outcomes;
  }
}
