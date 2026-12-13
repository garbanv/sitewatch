import { sendAlert } from './alerts.js';
import { pool, query } from './db.js';
import type { PerfState } from './types.js';

const WINDOW_MINUTES = 15;
const MIN_SAMPLES = 20;
/** The p75 must drop to 90% of the threshold before we call a site recovered (avoids flapping). */
const RECOVERY_FACTOR = 0.9;

interface Row {
  id: string;
  name: string;
  url: string;
  perf_state: PerfState;
  lcp_threshold_ms: number;
  samples: number;
  p75: number | null;
}

/**
 * Compares each site's 75th-percentile LCP over the last 15 minutes with its threshold.
 * Needs at least 20 samples in the window, so quiet sites never trigger it.
 */
export async function evaluatePerformance(): Promise<void> {
  const rows = await query<Row>(
    `SELECT s.id, s.name, s.url, s.perf_state, s.lcp_threshold_ms,
            count(r.lcp_ms)::int AS samples,
            (percentile_cont(0.75) WITHIN GROUP (ORDER BY r.lcp_ms))::float8 AS p75
     FROM sites s
     LEFT JOIN rum_events r
            ON r.site_id = s.id
           AND r.lcp_ms IS NOT NULL
           AND r.received_at > now() - make_interval(mins => $1)
     GROUP BY s.id`,
    [WINDOW_MINUTES],
  );

  for (const row of rows) {
    if (row.p75 === null || row.samples < MIN_SAMPLES) continue;
    const p75 = Math.round(row.p75);

    if (row.perf_state === 'ok' && p75 > row.lcp_threshold_ms) {
      await pool.query("UPDATE sites SET perf_state = 'slow' WHERE id = $1", [row.id]);
      await sendAlert(
        `🐢 ${row.name} is loading slowly`,
        `${row.url}\nLCP p75 is ${p75} ms over the last ${WINDOW_MINUTES} min (threshold ${row.lcp_threshold_ms} ms, ${row.samples} page views)`,
      );
    } else if (row.perf_state === 'slow' && p75 <= row.lcp_threshold_ms * RECOVERY_FACTOR) {
      await pool.query("UPDATE sites SET perf_state = 'ok' WHERE id = $1", [row.id]);
      await sendAlert(
        `⚡ ${row.name} loading speed is back to normal`,
        `${row.url}\nLCP p75 is ${p75} ms (threshold ${row.lcp_threshold_ms} ms)`,
      );
    }
  }
}
