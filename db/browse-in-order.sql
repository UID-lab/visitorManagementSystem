-- Select the application schema in DBeaver before running this statement.
-- Run the generated statement for the table you want to inspect.
WITH table_dates AS (
  SELECT TABLE_NAME,
    COALESCE(
      MAX(CASE WHEN COLUMN_NAME = 'created_at' THEN COLUMN_NAME END),
      MAX(CASE WHEN COLUMN_NAME = 'since' THEN COLUMN_NAME END),
      MAX(CASE WHEN COLUMN_NAME = 'decided_at' THEN COLUMN_NAME END),
      MAX(CASE WHEN COLUMN_NAME = 'granted_at' THEN COLUMN_NAME END),
      MAX(CASE WHEN COLUMN_NAME = 'carried_in' THEN COLUMN_NAME END),
      MAX(CASE WHEN COLUMN_NAME = 'entered_at' THEN COLUMN_NAME END),
      MAX(CASE WHEN COLUMN_NAME = 'sent_at' THEN COLUMN_NAME END),
      MAX(CASE WHEN COLUMN_NAME = 'period_end' THEN COLUMN_NAME END)
    ) AS order_column
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
  GROUP BY TABLE_NAME
), table_keys AS (
  SELECT TABLE_NAME,
    GROUP_CONCAT(CONCAT('`', REPLACE(COLUMN_NAME, '`', '``'), '` DESC') ORDER BY ORDINAL_POSITION SEPARATOR ', ') AS order_keys
  FROM information_schema.KEY_COLUMN_USAGE k
  JOIN table_dates d USING (TABLE_NAME)
  WHERE k.TABLE_SCHEMA = DATABASE() AND k.CONSTRAINT_NAME = 'PRIMARY'
    AND (d.order_column IS NULL OR k.COLUMN_NAME <> d.order_column)
  GROUP BY TABLE_NAME
)
SELECT t.TABLE_NAME AS table_name,
  CASE WHEN t.TABLE_NAME = 'visit_identity_evidence' THEN
    'SELECT e.visit_id, e.person_index FROM visit_identity_evidence e JOIN visits v ON v.id=e.visit_id ORDER BY v.created_at DESC, v.id DESC, e.person_index LIMIT 100;'
  ELSE CONCAT('SELECT * FROM `', REPLACE(t.TABLE_NAME, '`', '``'), '` ORDER BY ',
    CONCAT_WS(', ', CONCAT('`', t.order_column, '` DESC'), k.order_keys), ' LIMIT 100;') END AS browse_sql
FROM table_dates t
JOIN table_keys k ON k.TABLE_NAME = t.TABLE_NAME
ORDER BY t.TABLE_NAME;
