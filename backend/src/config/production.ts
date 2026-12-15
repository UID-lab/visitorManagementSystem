import { isRestrictedBootstrap } from './deployment-mode';
import { emailProvider } from '../common/mail/transport';
import { identityDataKey } from '../modules/visitors/evidence-crypto';

export function assertProductionConfig() {
  if (process.env.NODE_ENV !== 'production') return;
  identityDataKey();
  for (const key of ['JWT_ACCESS_SECRET', 'QR_SIGNING_SECRET', 'OTP_PEPPER']) {
    if ((process.env[key]?.length ?? 0) < 32) throw new Error(`${key} must be at least 32 characters in production`);
  }
  const mode = process.env.VMS_DEPLOYMENT_MODE ?? 'live';
  if (!['bootstrap', 'live'].includes(mode)) throw new Error('Invalid VMS_DEPLOYMENT_MODE');
  if (process.env.AWS_ACCESS_KEY_ID || process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_ENDPOINT) {
    throw new Error('Production AWS clients require the instance role and real endpoints');
  }
  for (const key of ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_TLS_CA', 'REDIS_URL', 'BRANDING_PUBLIC_TENANT_ID']) {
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
  for (const key of ['VISITOR_MAIL_FROM', 'REPORTS_FROM', 'DOCUMENTS_BUCKET', 'DOCUMENTS_KMS_KEY',
    'SQS_JOBS_URL', 'SQS_NOTIFICATIONS_URL', 'RESET_PUBLIC_ORIGIN', 'RESET_PROTECTED_EMAILS']) {
    if (!process.env[key]?.trim()) throw new Error(`${key} is required in production`);
  }
  for (const key of ['RESET_PUBLIC_ORIGIN', 'SQS_JOBS_URL', 'SQS_NOTIFICATIONS_URL']) {
    if (new URL(process.env[key]!).protocol !== 'https:') throw new Error(`${key} must use HTTPS`);
  }
  if (emailProvider() === 'ses' && !process.env.SQS_SES_EVENTS_URL?.startsWith('https://'))
    throw new Error('SQS_SES_EVENTS_URL must be an HTTPS queue URL for the SES provider');
  if (emailProvider() === 'smtp') {
    if (!process.env.SMTP_URL) throw new Error('SMTP_URL is required for the SMTP provider');
    const smtp = new URL(process.env.SMTP_URL);
    if (smtp.protocol !== 'smtps:' && (smtp.protocol !== 'smtp:' || smtp.searchParams.get('requireTLS') !== 'true'))
      throw new Error('SMTP_URL must use implicit TLS or require STARTTLS');
  }
}
