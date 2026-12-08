import pino from 'pino';
export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  redact: { paths: ['password', '*.password', '*.otp', 'phone', 'email'], censor: '[REDACTED]' },
  base: { service: process.env.SERVICE_NAME || 'hal-vms-api', env: process.env.NODE_ENV },
});
