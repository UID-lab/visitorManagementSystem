import { ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DataSource, EntityManager } from 'typeorm';

export const hashToken = (value: string) => createHash('sha256').update(value).digest('hex');

/** Public origin used in password setup/reset links. Throws when no safe origin is available. */
export function resetOrigin(origin?: string) {
  const configured = process.env.RESET_PUBLIC_ORIGIN || undefined;
  const selected = configured ?? (process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? '')
    ? origin : undefined) ?? (process.env.NODE_ENV !== 'production' ? 'http://localhost:5173' : '');
  let url: URL;
  try { url = new URL(selected); }
  catch { throw new ServiceUnavailableException('Reset link origin is unavailable'); }
  if (url.protocol !== 'https:' && (process.env.NODE_ENV === 'production' || url.protocol !== 'http:'))
    throw new ServiceUnavailableException('Reset link origin is unavailable');
  return url.origin;
}

/** How long a new-employee password setup link stays valid (default 72 hours). */
export const welcomeLinkMinutes = () => {
  const hours = Number(process.env.WELCOME_LINK_TTL_HOURS);
  return Math.round((Number.isFinite(hours) && hours > 0 && hours <= 168 ? hours : 72) * 60);
};

/**
 * Stores a one-time password setup token for the user and returns the link to email.
 * Only the SHA-256 digest is stored. Unlike an administrator reset, this does not lock the
 * account: the initial password keeps working until the employee chooses their own.
 */
export async function issueSetupLink(db: DataSource | EntityManager, userId: string, minutes: number, origin?: string) {
  const publicOrigin = resetOrigin(origin);
  const token = randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO password_reset_requests (id,user_id,status,token_hash,expires_at)
    VALUES (?,?,'ISSUED',?,NOW(6)+INTERVAL ${Math.trunc(minutes)} MINUTE) ON DUPLICATE KEY UPDATE
    status='ISSUED',token_hash=VALUES(token_hash),expires_at=VALUES(expires_at)`, [randomUUID(), userId, hashToken(token)]);
  return `${publicOrigin}/set-password#${token}`;
}
