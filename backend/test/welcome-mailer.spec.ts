import { createTransport } from 'nodemailer';
import { WelcomeMailer } from '../src/modules/users/welcome-mailer';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

describe('employee welcome mail', () => {
  const smtp = process.env.SMTP_URL;
  const from = process.env.VISITOR_MAIL_FROM;

  afterEach(() => {
    if (smtp === undefined) delete process.env.SMTP_URL;
    else process.env.SMTP_URL = smtp;
    if (from === undefined) delete process.env.VISITOR_MAIL_FROM;
    else process.env.VISITOR_MAIL_FROM = from;
  });

  it('uses the configured sender and the requested welcome template', async () => {
    process.env.SMTP_URL = 'smtp://localhost:1025';
    process.env.VISITOR_MAIL_FROM = 'desk@example.test';
    const sendMail = jest.fn().mockResolvedValue({ accepted: ['new@example.test'] });
    (createTransport as jest.Mock).mockReturnValue({ sendMail });
    await expect(new WelcomeMailer().send('1', 'Test Employee', 'new@example.test', 'initial-password')).resolves.toBe(true);
    expect(sendMail).toHaveBeenCalledWith({
      from: 'desk@example.test', to: 'new@example.test',
      subject: 'Welcome to Hatsoff Visitor Management System',
      text: 'Greeting from Hatsoff Team,\n\nHi Test Employee,\n\nThis is your email and password for the Hatsoff Visitor Management system.\n\nEmail: new@example.test\nPassword: initial-password\n\nThank you',
    });
  });

  it('returns a nonfatal failure when SMTP is unavailable', async () => {
    process.env.SMTP_URL = 'smtp://localhost:1025';
    process.env.VISITOR_MAIL_FROM = 'desk@example.test';
    (createTransport as jest.Mock).mockReturnValue({ sendMail: jest.fn().mockRejectedValue({ code: 'ETIMEDOUT' }) });
    await expect(new WelcomeMailer().send('1', 'Test Employee', 'new@example.test', 'initial-password')).resolves.toBe(false);
  });
});
