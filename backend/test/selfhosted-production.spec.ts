import { assertProductionConfig } from '../src/config/production';
import { isSelfHosted } from '../src/config/deployment-mode';

const config = {
  NODE_ENV: 'production',
  VMS_DEPLOYMENT_MODE: 'selfhosted',
  DB_HOST: 'db',
  DB_NAME: 'hal_vms',
  DB_USER: 'vms',
  DB_PASSWORD: 'fixture-password',
  REDIS_URL: 'redis://redis:6379/0',
  BRANDING_PUBLIC_TENANT_ID: 'tenant-hal',
  IDENTITY_DATA_KEY: Buffer.alloc(32, 1).toString('base64'),
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  QR_SIGNING_SECRET: 'y'.repeat(32),
  OTP_PEPPER: 'z'.repeat(32),
  AWS_ENDPOINT: 'http://elasticmq:9324',
  AWS_ACCESS_KEY_ID: 'elasticmq',
  AWS_SECRET_ACCESS_KEY: 'elasticmq',
  AWS_REGION: 'ap-south-1',
  SQS_NOTIFICATIONS_URL: 'http://elasticmq:9324/queue/hal-vms-notifications',
  SQS_JOBS_URL: 'http://elasticmq:9324/queue/hal-vms-jobs',
  EMAIL_PROVIDER: 'smtp',
  SMTP_URL: 'smtps://resend:fixture-key@smtp.resend.com:465',
  VISITOR_MAIL_FROM: 'visitors@example.com',
  REPORTS_FROM: 'reports@example.com',
  RESET_PUBLIC_ORIGIN: 'https://hatsoff-training.co.in',
  RESET_PROTECTED_EMAILS: 'admin@example.com',
};

afterEach(() => jest.restoreAllMocks());

it('accepts self-hosted production without AWS services, DB TLS CA, or a documents bucket', () => {
  jest.replaceProperty(process, 'env', { ...config });
  expect(isSelfHosted()).toBe(true);
  expect(assertProductionConfig).not.toThrow();
});

it('accepts STARTTLS SMTP and an optional DB TLS CA', () => {
  jest.replaceProperty(process, 'env', {
    ...config,
    SMTP_URL: 'smtp://resend:fixture-key@smtp.resend.com:587?requireTLS=true',
    DB_TLS_CA: '/run/certs/mysql-ca.pem',
  });
  expect(assertProductionConfig).not.toThrow();
});

it.each([
  ['JWT_ACCESS_SECRET', 'short'],
  ['QR_SIGNING_SECRET', 'short'],
  ['OTP_PEPPER', 'short'],
  ['IDENTITY_DATA_KEY', 'not-a-key'],
  ['DB_NAME', 'hal_vms_bootstrap'],
  ['EMAIL_PROVIDER', 'ses'],
  ['SMTP_URL', 'smtp://resend:fixture-key@smtp.resend.com:587'],
  ['SMTP_URL', 'smtps://resend:fixture-key@smtp.invalid:465'],
  ['SMTP_URL', 'smtps://resend:REPLACE_WITH_RESEND_API_KEY@smtp.resend.com:465'],
  ['SMTP_URL', 'smtps://resend@smtp.resend.com:465'],
  ['SMTP_URL', 'smtps://smtp.resend.com:465'],
  ['VISITOR_MAIL_FROM', 'not-an-email'],
  ['REPORTS_FROM', 'HATSOFF <reports@>'],
  ['RESET_PUBLIC_ORIGIN', 'http://hatsoff-training.co.in'],
  ['AWS_ENDPOINT', 'https://sqs.ap-south-1.amazonaws.com'],
  ['SQS_JOBS_URL', 'https://sqs.ap-south-1.amazonaws.com/123/hal-vms-jobs'],
  ['SQS_NOTIFICATIONS_URL', 'http://queues.example.com/queue/hal-vms-notifications'],
  ['DOCUMENTS_BUCKET', 'live-visitor-evidence'],
  ['DOCUMENTS_KMS_KEY', 'fixture-kms-key'],
  ['SQS_SES_EVENTS_URL', 'http://elasticmq:9324/queue/hal-vms-ses-events'],
])('rejects unsafe self-hosted setting %s', (key, value) => {
  jest.replaceProperty(process, 'env', { ...config, [key]: value });
  expect(assertProductionConfig).toThrow();
});

it.each([
  'IDENTITY_DATA_KEY', 'DB_PASSWORD', 'REDIS_URL', 'BRANDING_PUBLIC_TENANT_ID',
  'AWS_ENDPOINT', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY',
  'SQS_JOBS_URL', 'SQS_NOTIFICATIONS_URL', 'SMTP_URL',
  'VISITOR_MAIL_FROM', 'REPORTS_FROM', 'RESET_PUBLIC_ORIGIN', 'RESET_PROTECTED_EMAILS',
])('requires %s in self-hosted production', (key) => {
  const env: Record<string, string> = { ...config };
  delete env[key];
  jest.replaceProperty(process, 'env', env);
  expect(assertProductionConfig).toThrow();
});

it('keeps live mode rejecting local AWS endpoints and requiring the documents bucket', () => {
  jest.replaceProperty(process, 'env', { ...config, VMS_DEPLOYMENT_MODE: 'live' });
  expect(assertProductionConfig).toThrow('instance role');

  const live: Record<string, string> = { ...config, VMS_DEPLOYMENT_MODE: 'live', DB_TLS_CA: '/run/fixture.pem' };
  delete live.AWS_ENDPOINT;
  delete live.AWS_ACCESS_KEY_ID;
  delete live.AWS_SECRET_ACCESS_KEY;
  jest.replaceProperty(process, 'env', live);
  expect(assertProductionConfig).toThrow('DOCUMENTS_BUCKET is required');
});
