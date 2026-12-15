import { isSyntheticVisitorEmail } from '../src/config/deployment-mode';
import { assertProductionConfig } from '../src/config/production';
import { createMailTransport, mailConfigured } from '../src/common/mail/transport';

const config = {
  NODE_ENV: 'production',
  VMS_DEPLOYMENT_MODE: 'bootstrap',
  DB_HOST: 'database.example.test',
  DB_NAME: 'hal_vms_bootstrap',
  DB_USER: 'bootstrap_only',
  DB_PASSWORD: 'fixture',
  DB_TLS_CA: '/run/fixture.pem',
  REDIS_URL: 'redis://redis:6379/1',
  BRANDING_PUBLIC_TENANT_ID: 'synthetic',
  IDENTITY_DATA_KEY: Buffer.alloc(32, 1).toString('base64'),
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  QR_SIGNING_SECRET: 'y'.repeat(32),
  OTP_PEPPER: 'z'.repeat(32),
};

afterEach(() => jest.restoreAllMocks());

it('starts production bootstrap without a domain, blocks transport even when SES is selected, and uses an isolated schema', () => {
  jest.replaceProperty(process, 'env', { ...config, EMAIL_PROVIDER: 'ses' });
  expect(assertProductionConfig).not.toThrow();
  expect(mailConfigured()).toBe(false);
  expect(createMailTransport).toThrow('disabled during restricted bootstrap');
});

it.each([
  ['DB_NAME', 'hal_vms'],
  ['SMTP_URL', 'smtp://external.example.test'],
  ['SQS_JOBS_URL', 'https://sqs.example.test/jobs'],
  ['DOCUMENTS_BUCKET', 'live-visitor-evidence'],
  ['RESET_PUBLIC_ORIGIN', 'http://192.0.2.20'],
])('rejects unsafe bootstrap setting %s', (key, value) => {
  jest.replaceProperty(process, 'env', { ...config, [key]: value });
  expect(assertProductionConfig).toThrow();
});

it('accepts only reserved .test domains for synthetic visitors', () => {
  expect(isSyntheticVisitorEmail('visitor@example.test')).toBe(true);
  expect(isSyntheticVisitorEmail('visitor@example.com')).toBe(false);
  expect(isSyntheticVisitorEmail('visitor@example.test.com')).toBe(false);
});
