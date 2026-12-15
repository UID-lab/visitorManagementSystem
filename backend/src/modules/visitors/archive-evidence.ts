import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { DataSource } from 'typeorm';
import { logger } from '../../common/logger';
import { StorageService } from '../storage/storage.service';
import { openEvidence } from './evidence-crypto';

export async function archiveEvidence(db: DataSource, storage: StorageService, signal: AbortSignal) {
  while (!signal.aborted) {
    try {
      // Save keys before sending to S3. Retries reuse the same keys after a
      // crash or failed commit, and readers use them only after both writes.
      const pending = await db.transaction(async em => {
        const [row] = await em.query(`SELECT visit_id, person_index, face_object_key, government_object_key
          FROM visit_identity_evidence WHERE archive_next_at <= NOW(6)
          ORDER BY archive_next_at,visit_id,person_index LIMIT 1 FOR UPDATE SKIP LOCKED`);
        if (!row) return false;
        await em.query(`UPDATE visit_identity_evidence SET
          face_object_key=COALESCE(face_object_key,?), government_object_key=COALESCE(government_object_key,?)
          WHERE visit_id=? AND person_index=?`, [
          `identity/${randomUUID()}.jpeg`, `identity/${randomUUID()}.jpeg`, row.visit_id, row.person_index,
        ]);
        return true;
      });
      if (pending) {
        await db.transaction(async em => {
          const [row] = await em.query(`SELECT visit_id, person_index, face, government_id, archive_attempts,
            face_object_key, government_object_key FROM visit_identity_evidence
            WHERE archive_next_at <= NOW(6) AND face_object_key IS NOT NULL
            ORDER BY archive_next_at,visit_id,person_index LIMIT 1 FOR UPDATE SKIP LOCKED`);
          if (!row) return;
          const { visit_id: visit, person_index: index } = row;
          try {
            const face = await storage.putIdentity(row.face_object_key, openEvidence(row.face, visit, index, 'face'));
            const id = await storage.putIdentity(row.government_object_key, openEvidence(row.government_id, visit, index, 'government-id'));
            await em.query(`UPDATE visit_identity_evidence SET face_sha256=?, government_sha256=?,
              archived_at=NOW(6), archive_next_at=NULL WHERE visit_id=? AND person_index=?`, [face, id, visit, index]);
          } catch {
            const attempts = Number(row.archive_attempts) + 1;
            await em.query(`UPDATE visit_identity_evidence SET archive_attempts=?,
              archive_next_at=TIMESTAMPADD(SECOND,?,NOW(6)) WHERE visit_id=? AND person_index=?`,
            [attempts, Math.min(3600, 15 * 2 ** Math.min(attempts, 8)), visit, index]);
            logger.warn({ attempts }, 'identity.archive_retry');
          }
        });
      }
    } catch { logger.error('identity.archive_poll_failed'); }
    await delay(1500, undefined, { signal }).catch(() => undefined);
  }
}
