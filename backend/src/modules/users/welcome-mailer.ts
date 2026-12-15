import { Injectable } from '@nestjs/common';
import { createMailTransport, mailConfigured } from '../../common/mail/transport';
import { logger } from '../../common/logger';

@Injectable()
export class WelcomeMailer {
  async send(id: string, name: string, email: string, password: string): Promise<boolean> {
    try {
      const from = process.env.VISITOR_MAIL_FROM;
      if (!mailConfigured() || (!from && process.env.NODE_ENV !== 'production')) throw Object.assign(new Error(), { code: 'SMTP_NOT_CONFIGURED' });
      const result = await createMailTransport().sendMail({
        from: from || 'vms@hatsoff-training.com', to: email, subject: 'Welcome to Hatsoff Visitor Management System',
        text: process.env.NODE_ENV === 'production' ? `Greeting from HATSOFF Team,

Hi ${name},

Your HATSOFF Visitor Management account (${email}) is ready. Ask your administrator for a password setup link, or select Forgot password on the sign-in page.

Thank you` : `Greeting from Hatsoff Team,

Hi ${name},

This is your email and password for the Hatsoff Visitor Management system.

Email: ${email}
Password: ${password}

Thank you`,
      });
      if (!result.accepted.length) throw Object.assign(new Error(), { code: 'SMTP_RECIPIENT_REJECTED' });
      return true;
    } catch (error) {
      const code = (error as { code?: string })?.code;
      logger.warn({ employeeId: id, code: typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code : 'SMTP_FAILURE' }, 'employee.welcome_email_failed');
      return false;
    }
  }
}
