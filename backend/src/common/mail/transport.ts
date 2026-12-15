import { isRestrictedBootstrap } from '../../config/deployment-mode';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { createTransport, type SendMailOptions } from 'nodemailer';

export function emailProvider(): 'ses' | 'smtp' {
  const provider = process.env.EMAIL_PROVIDER ?? (process.env.NODE_ENV === 'production' ? 'ses' : 'smtp');
  if (provider !== 'ses' && provider !== 'smtp') throw new Error('EMAIL_PROVIDER must be ses or smtp');
  return provider;
}

export function mailConfigured() {
  if (isRestrictedBootstrap()) return false;
  return emailProvider() === 'ses' || Boolean(process.env.SMTP_URL);
}

export function verifiedSender(): string {
  return process.env.VISITOR_MAIL_FROM || (process.env.NODE_ENV === 'production'
    ? 'HATSOFF Visitor Management <vms@hatsoff-training.com>' : 'visitors@hal.example.com');
}

export function replyAddress(address?: string): string | undefined {
  return address && /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(address) && !/[\r\n]/.test(address) ? address : undefined;
}

let sesClient: SESv2Client | undefined;

export function createMailTransport() {
  if (isRestrictedBootstrap()) throw new Error('Email delivery is disabled during restricted bootstrap');
  if (emailProvider() === 'ses') {
    sesClient ??= new SESv2Client({ region: process.env.AWS_REGION || 'ap-south-1', maxAttempts: 1, requestHandler: { connectionTimeout: 5000, requestTimeout: 20_000, throwOnRequestTimeout: true } });
    const ses = createTransport({ SES: { sesClient, SendEmailCommand } });
    return {
      sendMail: async (message: SendMailOptions) => {
        const result = await ses.sendMail({
          ...message, from: verifiedSender(),
          ses: { ConfigurationSetName: process.env.SES_CONFIGURATION_SET || 'hatsoff-vms-production' },
        });
        return { messageId: result.response, accepted: result.envelope?.to ?? [] };
      },
    };
  }
  const url = process.env.SMTP_URL;
  if (!url) throw new Error('SMTP is not configured');
  return createTransport({ url, connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000 });
}
