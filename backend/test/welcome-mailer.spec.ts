import { createTransport } from 'nodemailer';
import { WelcomeMailer } from '../src/modules/users/welcome-mailer';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

describe('employee welcome mail', () => {
  const saved = { ...process.env };
  const query = jest.fn().mockResolvedValue([]);
  const mailer = () => new WelcomeMailer({ query } as any);

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.SMTP_URL = 'smtp://localhost:1025';
    process.env.VISITOR_MAIL_FROM = 'desk@example.test';
    process.env.RESET_PUBLIC_ORIGIN = 'https://hatsoff.example.test';
  });
  afterEach(() => { process.env = { ...saved }; });

  it('emails the requested template with a one-time setup link and no password', async () => {
    const sendMail = jest.fn().mockResolvedValue({ accepted: ['new@example.test'] });
    (createTransport as jest.Mock).mockReturnValue({ sendMail });
    await expect(mailer().send('user-1', 'Test Employee', 'new@example.test')).resolves.toBe(true);
    const message = sendMail.mock.calls[0][0];
    expect(message).toEqual(expect.objectContaining({ from: 'desk@example.test', to: 'new@example.test', subject: 'Welcome to Hatsoff Visitor Management System' }));
    expect(message.text).toMatch(/^Greeting from HATSOFF Team,\n\nHi Test Employee,\n\nYour HATSOFF Visitor Management account \(new@example\.test\) is ready\.\n\nhttps:\/\/hatsoff\.example\.test\/set-password#[A-Za-z0-9_-]{43}\n\nThank you$/);
    expect(message.html).toContain('Set your password');
    // Only the digest is stored, and the link outlives the old 15 minute reset window.
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('password_reset_requests');
    expect(sql).toContain('INTERVAL 4320 MINUTE');
    expect(params[1]).toBe('user-1');
    expect(message.text).not.toContain(params[2]);
  });

  it('returns a nonfatal failure when mail is unavailable', async () => {
    (createTransport as jest.Mock).mockReturnValue({ sendMail: jest.fn().mockRejectedValue({ code: 'ETIMEDOUT' }) });
    await expect(mailer().send('user-1', 'Test Employee', 'new@example.test')).resolves.toBe(false);
  });

  it('returns a nonfatal failure when mail is not configured', async () => {
    delete process.env.SMTP_URL;
    process.env.EMAIL_PROVIDER = 'smtp';
    await expect(mailer().send('user-1', 'Test Employee', 'new@example.test')).resolves.toBe(false);
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('attempts every employee in a background batch even when some fail', async () => {
    const instance = mailer();
    const send = jest.spyOn(instance, 'send').mockImplementation(async id => id !== 'e2');
    instance.sendInBackground(['e1', 'e2', 'e3', 'e4', 'e5'].map(id => ({ id, name: id, email: `${id}@example.test` })), 2);
    for (let tick = 0; tick < 20 && send.mock.calls.length < 5; tick++) await new Promise(resolve => setImmediate(resolve));
    expect(send.mock.calls.map(call => call[0])).toEqual(['e1', 'e2', 'e3', 'e4', 'e5']);
  });
});
