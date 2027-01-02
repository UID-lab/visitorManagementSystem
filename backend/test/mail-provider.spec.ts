import { createMailTransport, emailProvider, mailErrorDetails, replyAddress } from '../src/common/mail/transport';
import { createTransport } from 'nodemailer';
jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks(); });

it('uses SES by default in production, pins the sender and records provider acceptance', async () => {
  jest.replaceProperty(process, 'env', { NODE_ENV: 'production' });
  const sendMail = jest.fn().mockResolvedValue({ messageId: '<accepted-id@ap-south-1.amazonses.com>', response: 'accepted-id', envelope: { to: ['visitor@example.test'] } });
  jest.mocked(createTransport).mockReturnValue({ sendMail } as any);
  expect(emailProvider()).toBe('ses');
  const result = await createMailTransport().sendMail({
    from: 'host@example.test', to: 'visitor@example.test', replyTo: 'host@example.test', text: 'Synthetic test',
  });
  expect(result).toEqual({ messageId: 'accepted-id', accepted: ['visitor@example.test'] });
  expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
    from: 'HATSOFF Visitor Management <vms@hatsoff-training.com>',
    replyTo: 'host@example.test',
    ses: { ConfigurationSetName: 'hatsoff-vms-production' },
  }));
  expect(replyAddress('host@example.test\r\nBcc: other@example.test')).toBeUndefined();
});

it('keeps the local SMTP transport', () => {
  jest.replaceProperty(process, 'env', { NODE_ENV: 'test', SMTP_URL: 'smtp://127.0.0.1:1025' });
  createMailTransport();
  expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({ url: 'smtp://127.0.0.1:1025' }));
});

it('sanitizes mail error details for logging', () => {
  expect(mailErrorDetails({ code: 'EDNS', responseCode: 535, command: 'AUTH LOGIN', response: '535 for stanley@example.test', message: 'secret' }))
    .toEqual({ code: 'EDNS', responseCode: 535, command: 'AUTH LOGIN' });
  expect(mailErrorDetails({ code: 'bad code!', responseCode: '535', command: 'AUTH; rm' })).toEqual({ code: 'SMTP_FAILURE' });
  expect(mailErrorDetails(new Error('boom'))).toEqual({ code: 'SMTP_FAILURE' });
  expect(mailErrorDetails(undefined)).toEqual({ code: 'SMTP_FAILURE' });
});
