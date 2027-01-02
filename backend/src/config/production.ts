import { isRestrictedBootstrap } from './deployment-mode';
import { emailProvider } from '../common/mail/transport';
import { identityDataKey } from '../modules/visitors/evidence-crypto';

// Self-hosted production runs the queue on the same private Docker network
// (ElasticMQ). Only internal hostnames may be used for the SQS endpoint and
// queue URLs so a misconfiguration cannot point visitor data at an external
// service or silently fall back to real AWS endpoints.
function assertInternalQueueUrl(key: string) {
  const url = new URL(process.env[key]!);
  const host = url.hostname.toLowerCase();
  const internal = host === 'localhost' || host === '::1' || host.startsWith('127.')
    || !host.includes('.') || host.endsWith('.local') || host.endsWith('.internal');
  if (!['http:', 'https:'].includes(url.protocol) || !internal)
    throw new Error(`${key} must be an internal queue URL in self-hosted production`);
}

export function assertProductionConfig() {
  if (process.env.NODE_ENV !== 'production') return;
  identityDataKey();
  for (const key of ['JWT_ACCESS_SECRET', 'QR_SIGNING_SECRET', 'OTP_PEPPER']) {
    if ((process.env[key]?.length ?? 0) < 32) throw new Error(`${key} must be at least 32 characters in production`);
  }
  const mode = process.env.VMS_DEPLOYMENT_MODE ?? 'live';
  if (!['bootstrap', 'live', 'selfhosted'].includes(mode)) throw new Error('Invalid VMS_DEPLOYMENT_MODE');
  const selfhosted = mode === 'selfhosted';
  if (!selfhosted && (process.env.AWS_ACCESS_KEY_ID || process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_ENDPOINT)) {
    throw new Error('Production AWS clients require the instance role and real endpoints');
  }
  if (selfhosted) {
    // Dummy credentials for the local ElasticMQ queue only; they are never
    // valid AWS credentials and the endpoint must stay on the private network.
    for (const key of ['AWS_ENDPOINT', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']) {
      if (!process.env[key]?.trim()) throw new Error(`${key} is required in self-hosted production`);
    }
    assertInternalQueueUrl('AWS_ENDPOINT');
    // Evidence stays encrypted in MySQL in self-hosted mode; S3 archival and
    // SES event handling are AWS-only and must not be half-configured.
    for (const key of ['DOCUMENTS_BUCKET', 'DOCUMENTS_KMS_KEY', 'SQS_SES_EVENTS_URL']) {
      if (process.env[key]?.trim()) throw new Error(`${key} must be unset in self-hosted production`);
    }
    if (emailProvider() !== 'smtp') throw new Error('EMAIL_PROVIDER must be smtp in self-hosted production');
  }
  // DB_TLS_CA is optional only when MySQL is reachable solely over the
  // private Docker network; when set, TLS is still used (see config.service).
  const required = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'REDIS_URL', 'BRANDING_PUBLIC_TENANT_ID',
    ...(selfhosted ? [] : ['DB_TLS_CA'])];
  for (const key of required) {
    if (!process.env[key]?.trim()) throw new Error(`${key} is required in production`);
  }
  if (isRestrictedBootstrap()) {
    if (process.env.DB_NAME !== 'hal_vms_bootstrap') throw new Error('Bootstrap requires the isolated hal_vms_bootstrap database');
    for (const key of ['DOCUMENTS_BUCKET', 'SQS_NOTIFICATIONS_URL', 'SQS_JOBS_URL', 'SQS_SES_EVENTS_URL', 'SMTP_URL', 'RESET_PUBLIC_ORIGIN']) {
      if (process.env[key]?.trim()) throw new Error(`${key} must be unset in restricted bootstrap`);
    }
    return;
  }
  if (process.env.DB_NAME !== 'hal_vms') throw new Error('Live production requires the hal_vms database');
  for (const key of ['VISITOR_MAIL_FROM', 'REPORTS_FROM',
    ...(selfhosted ? [] : ['DOCUMENTS_BUCKET', 'DOCUMENTS_KMS_KEY']),
    'SQS_JOBS_URL', 'SQS_NOTIFICATIONS_URL', 'RESET_PUBLIC_ORIGIN', 'RESET_PROTECTED_EMAILS']) {
    if (!process.env[key]?.trim()) throw new Error(`${key} is required in production`);
  }
  if (new URL(process.env.RESET_PUBLIC_ORIGIN!).protocol !== 'https:')
    throw new Error('RESET_PUBLIC_ORIGIN must use HTTPS');
  if (selfhosted) {
    assertInternalQueueUrl('SQS_JOBS_URL');
    assertInternalQueueUrl('SQS_NOTIFICATIONS_URL');
  } else {
    for (const key of ['SQS_JOBS_URL', 'SQS_NOTIFICATIONS_URL']) {
      if (new URL(process.env[key]!).protocol !== 'https:') throw new Error(`${key} must use HTTPS`);
    }
  }
  if (emailProvider() === 'ses' && !process.env.SQS_SES_EVENTS_URL?.startsWith('https://'))
    throw new Error('SQS_SES_EVENTS_URL must be an HTTPS queue URL for the SES provider');
  for (const key of ['VISITOR_MAIL_FROM', 'REPORTS_FROM']) {
    const sender = process.env[key]!;
    const address = sender.match(/<([^<>]+)>/)?.[1] ?? sender.trim();
    if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(address))
      throw new Error(`${key} must contain a valid email address`);
  }
  if (emailProvider() === 'smtp') {
    if (!process.env.SMTP_URL) throw new Error('SMTP_URL is required for the SMTP provider');
    if (process.env.SMTP_URL.includes('REPLACE_')) throw new Error('SMTP_URL still contains a REPLACE_ placeholder');
    const smtp = new URL(process.env.SMTP_URL);
    if (smtp.protocol !== 'smtps:' && (smtp.protocol !== 'smtp:' || smtp.searchParams.get('requireTLS') !== 'true'))
      throw new Error('SMTP_URL must use implicit TLS or require STARTTLS');
    const host = smtp.hostname.toLowerCase();
    if (host.endsWith('.invalid') || host === 'example.com' || host.endsWith('.example.com'))
      throw new Error('SMTP_URL host is a placeholder, not a real mail server');
    if (selfhosted && (!smtp.username || !smtp.password))
      throw new Error('SMTP_URL must include username and password credentials in self-hosted production');
  }
}
