import { config } from './config.js';
import { query } from './db.js';
import { runEndpointCheck } from './api-check.js';
import { recordRun, runCheck, type EndpointRun } from './checker.js';
import type { Endpoint, Site } from './types.js';

/** Endpoints of one site are called at most this many at a time, to go easy on the API. */
const ENDPOINTS_IN_PARALLEL = 5;

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Atomically claims sites whose check is due by bumping last_checked_at.
 * SKIP LOCKED keeps this safe if you ever run more than one instance.
 */
const CLAIM_SQL = `
  UPDATE sites SET last_checked_at = now()
  WHERE id IN (
    SELECT id FROM sites
    WHERE enabled
      AND id <> ALL($2::uuid[])
      AND (last_checked_at IS NULL
           -- Browser checks are heavy, so they run at most once a minute
           OR last_checked_at <= now() - make_interval(secs => CASE WHEN browser_check
                                                                     THEN greatest(check_interval_seconds, 60)
                                                                     ELSE check_interval_seconds END))
    ORDER BY last_checked_at NULLS FIRST
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  )
  RETURNING *`;

const inFlight = new Set<string>();

async function checkSite(site: Site): Promise<void> {
  try {
    const endpoints = await query<Endpoint>(
      'SELECT * FROM endpoints WHERE site_id = $1 AND enabled ORDER BY created_at',
      [site.id],
    );
    const [page, endpointRuns] = await Promise.all([
      site.check_page ? runCheck(site) : Promise.resolve(null),
      mapLimit(endpoints, ENDPOINTS_IN_PARALLEL, async (endpoint): Promise<EndpointRun> => ({
        endpoint,
        result: await runEndpointCheck(endpoint, site.timeout_ms),
      })),
    ]);
    await recordRun(site.id, page, endpointRuns);
    if (page && !page.ok) console.log(`[check] ${site.name} failed: ${page.error}`);
    for (const { endpoint, result } of endpointRuns) {
      if (!result.ok) console.log(`[check] ${site.name} / ${endpoint.name} failed: ${result.error}`);
    }
  } catch (err) {
    console.error(`[check] ${site.name} errored:`, err);
  }
}

/** Starts the polling loop and returns a function that stops it. */
export function startScheduler(): () => void {
  let ticking = false;

  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      const free = config.maxConcurrentChecks - inFlight.size;
      if (free <= 0) return;
      const due = await query<Site>(CLAIM_SQL, [free, [...inFlight]]);
      for (const site of due) {
        inFlight.add(site.id);
        void checkSite(site).finally(() => inFlight.delete(site.id));
      }
    } catch (err) {
      console.error('[scheduler] tick failed:', err);
    } finally {
      ticking = false;
    }
  };

  const timer = setInterval(tick, config.schedulerTickMs);
  void tick();
  return () => clearInterval(timer);
}
