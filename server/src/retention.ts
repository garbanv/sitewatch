import { config } from './config.js';
import { pool } from './db.js';

const TARGETS = [
  ['checks', 'checked_at'],
  ['endpoint_checks', 'checked_at'],
  ['page_checks', 'checked_at'],
  ['rum_events', 'received_at'],
  ['error_events', 'received_at'],
] as const;

/** Deletes raw rows older than RETENTION_DAYS. Incidents are kept. */
export async function purgeOldData(): Promise<void> {
  for (const [table, column] of TARGETS) {
    const result = await pool.query(
      `DELETE FROM ${table} WHERE ${column} < now() - make_interval(days => $1)`,
      [config.retentionDays],
    );
    if (result.rowCount) console.log(`[retention] deleted ${result.rowCount} rows from ${table}`);
  }
}
