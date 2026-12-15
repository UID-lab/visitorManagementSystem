import datasource from '../../config/data-source';

async function main() {
  const days = Number(process.env.VISITOR_RETENTION_REVIEW_DAYS);
  if (!Number.isSafeInteger(days) || days < 1 || days > 3650 || process.argv.length !== 2) {
    throw new Error('Set VISITOR_RETENTION_REVIEW_DAYS to a whole number from 1 to 3650');
  }
  await datasource.initialize();
  try {
    // Review terminal visits using their last known activity. Return only counts.
    const [row] = await datasource.query(`
      SELECT COUNT(*) AS terminal_visits, COALESCE(SUM(EXISTS (
        SELECT 1 FROM visit_identity_evidence evidence WHERE evidence.visit_id = visits.id
      )),0) AS visits_with_evidence
      FROM visits
      WHERE status IN ('CHECKED_OUT','REJECTED','CANCELLED')
        AND GREATEST(scheduled_end, COALESCE(checked_out_at, scheduled_end)) < TIMESTAMPADD(DAY, ?, UTC_TIMESTAMP())
    `, [-days]);
    console.log(JSON.stringify({
      reviewDays: days,
      terminalVisits: Number(row.terminal_visits),
      visitsWithEvidence: Number(row.visits_with_evidence),
    }));
  } finally {
    await datasource.destroy();
  }
}
void main().catch(error => {
  console.error(error instanceof Error && error.message.startsWith('Set VISITOR_RETENTION_REVIEW_DAYS')
    ? error.message : 'Visitor retention review failed');
  process.exitCode = 1;
});
