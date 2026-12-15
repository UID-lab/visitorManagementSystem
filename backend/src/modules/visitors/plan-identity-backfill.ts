import datasource from '../../config/data-source';

async function main() {
  if (process.argv.slice(2).some(argument => argument !== '--queue')) throw new Error('Use no arguments for dry run or --queue');
  const queue = process.argv.includes('--queue');
  if (queue && (process.env.NODE_ENV === 'production' || !process.env.DOCUMENTS_BUCKET))
    throw new Error('Queuing is restricted to an isolated database with an evidence bucket');
  await datasource.initialize();
  try {
    const where = "archived_at IS NULL AND archive_next_at IS NULL AND LEFT(face, 7) = X'4841542D494401' AND LEFT(government_id, 7) = X'4841542D494401'";
    const [counts] = await datasource.query(`SELECT COUNT(*) AS eligible FROM visit_identity_evidence WHERE ${where}`);
    console.log(JSON.stringify({ mode: queue ? 'queue' : 'dry-run', eligible: Number(counts.eligible) }));
    if (queue) {
      const result = await datasource.query(`UPDATE visit_identity_evidence SET archive_next_at=NOW(6)
        WHERE ${where} ORDER BY visit_id,person_index LIMIT 100`);
      console.log(JSON.stringify({ scheduled: result.affectedRows }));
    }
  } finally { await datasource.destroy(); }
}
void main().catch(() => { console.error('Identity archive planning failed'); process.exitCode = 1; });
