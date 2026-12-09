import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppConfig } from '../../config/config.service';

const graceSeconds = 6 * 3600;
const sign = (value: string) => createHmac('sha256', AppConfig.qr.secret).update(value).digest('base64url');

export function signPass(visitId: string, end: Date) {
  const body = `v1|${visitId}|${Math.floor(end.getTime() / 1000) + graceSeconds}`;
  return `${body}|${sign(body)}`;
}

export function verifyPass(raw: unknown, now = Date.now()) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  let value = raw.trim();
  if (/^https?:\/\//i.test(value)) {
    try { value = new URL(value).searchParams.get('token') ?? ''; } catch { return null; }
  }
  const match = /^(v1\|([\w-]{1,36})\|(\d{1,12}))\|([\w-]{43})$/.exec(value);
  if (!match || Number(match[3]) <= Math.floor(now / 1000)) return null;
  if (!timingSafeEqual(Buffer.from(sign(match[1])), Buffer.from(match[4]))) return null;
  return { visitId: match[2] };
}
