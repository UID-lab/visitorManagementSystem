import { identityDataKey } from '../modules/visitors/evidence-crypto';

export function assertProductionConfig() {
  if (process.env.NODE_ENV !== 'production') return;
  identityDataKey();
  for (const key of ['JWT_ACCESS_SECRET', 'QR_SIGNING_SECRET', 'OTP_PEPPER']) {
    if ((process.env[key]?.length ?? 0) < 32) throw new Error(`${key} must be at least 32 characters in production`);
  }
  for (const key of ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_TLS_CA', 'REDIS_URL', 'SMTP_URL',
    'VISITOR_MAIL_FROM', 'REPORTS_FROM', 'DOCUMENTS_BUCKET', 'DOCUMENTS_KMS_KEY', 'SQS_JOBS_URL',
    'SQS_NOTIFICATIONS_URL', 'RESET_PUBLIC_ORIGIN', 'BRANDING_PUBLIC_TENANT_ID', 'RESET_PROTECTED_EMAILS']) {
    if (!process.env[key]?.trim()) throw new Error(`${key} is required in production`);
  }
  for (const key of ['RESET_PUBLIC_ORIGIN', 'SQS_JOBS_URL', 'SQS_NOTIFICATIONS_URL']) {
    if (new URL(process.env[key]!).protocol !== 'https:') throw new Error(`${key} must use HTTPS`);
  }
  const smtp = new URL(process.env.SMTP_URL!);
  if (smtp.protocol !== 'smtps:' && (smtp.protocol !== 'smtp:' || smtp.searchParams.get('requireTLS') !== 'true'))
    throw new Error('SMTP_URL must use implicit TLS or require STARTTLS');
  if (process.env.AWS_ENDPOINT) throw new Error('AWS emulation is disabled in production');
}
