import { Injectable } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { logger } from '../../common/logger';

@Injectable()
export class WelcomeMailer {
  async send(id: string, name: string, email: string, password: string): Promise<boolean> {
    try {
      const smtp = process.env.SMTP_URL;
      const from = process.env.VISITOR_MAIL_FROM;
      if (!smtp || !from) throw Object.assign(new Error(), { code: 'SMTP_NOT_CONFIGURED' });
      const result = await createTransport({ url: smtp, connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000 }).sendMail({
        from, to: email, subject: 'Welcome to Hatsoff Visitor Management System',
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
