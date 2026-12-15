import datasource from '../../config/data-source';
import { identityDataKey, isEncryptedEvidence, sealEvidence } from './evidence-crypto';

async function main() {
  const key = identityDataKey();
  if (!key) throw new Error('Set IDENTITY_DATA_KEY before encrypting existing evidence');
  await datasource.initialize();
  let count = 0;
  try {
    for (;;) {
      const encrypted = await datasource.transaction(async em => {
        const rows: { visit_id: string; person_index: number; face: Buffer; government_id: Buffer }[] = await em.query(
          "SELECT visit_id, person_index, face, government_id FROM visit_identity_evidence WHERE LEFT(face, 7) != X'4841542D494401' OR LEFT(government_id, 7) != X'4841542D494401' ORDER BY visit_id, person_index LIMIT 100 FOR UPDATE");
        for (const row of rows) {
          const { visit_id: id, person_index: index, face, government_id: governmentId } = row;
          await em.query('UPDATE visit_identity_evidence SET face=?, government_id=? WHERE visit_id=? AND person_index=?', [
            isEncryptedEvidence(face) ? face : sealEvidence(face, id, index, 'face', key),
            isEncryptedEvidence(governmentId) ? governmentId : sealEvidence(governmentId, id, index, 'government-id', key),
            id, index,
          ]);
        }
        return rows.length;
      });
      if (!encrypted) break;
      count += encrypted;
    }
    console.log('Encrypted identity evidence rows:', count);
  } finally { await datasource.destroy(); }
}
void main().catch(() => { console.error('Identity evidence migration failed'); process.exitCode = 1; });
