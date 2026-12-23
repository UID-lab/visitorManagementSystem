import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppConfig } from '../../config/config.service';

const graceSeconds = 6 * 3600;
const sign = (value: string) => createHmac('sha256', AppConfig.qr.secret).update(value).digest('base64url');

/** Per-person pass: lead is personIndex 0, companions are 1..n. Each person gets a distinct QR. */
export function signPass(visitId: string, end: Date, personIndex = 0) {
  const body = `v2|${visitId}|${personIndex}|${Math.floor(end.getTime() / 1000) + graceSeconds}`;
  return `${body}|${sign(body)}`;
}

export function verifyPass(raw: unknown, now = Date.now()) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  let value = raw.trim();
  if (/^https?:\/\//i.test(value)) {
    try { value = new URL(value).searchParams.get('token') ?? ''; } catch { return null; }
  }
  const v2 = /^(v2\|([\w-]{1,36})\|(\d{1,3})\|(\d{1,12}))\|([\w-]{43})$/.exec(value);
  if (v2) {
    if (Number(v2[4]) <= Math.floor(now / 1000)) return null;
    if (!timingSafeEqual(Buffer.from(sign(v2[1])), Buffer.from(v2[5]))) return null;
    return { visitId: v2[2], personIndex: Number(v2[3]) };
  }
  // Legacy visit-level passes issued before per-person QRs remain valid for the lead.
  const v1 = /^(v1\|([\w-]{1,36})\|(\d{1,12}))\|([\w-]{43})$/.exec(value);
  if (!v1 || Number(v1[3]) <= Math.floor(now / 1000)) return null;
  if (!timingSafeEqual(Buffer.from(sign(v1[1])), Buffer.from(v1[4]))) return null;
  return { visitId: v1[2], personIndex: 0 };
}
