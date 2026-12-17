import { config } from './config.js';
import { query } from './db.js';
import { runEndpointCheck } from './api-check.js';
import { recordRun, runCheck, type EndpointRun, type PageRun } from './checker.js';
import { runCollections } from './collections.js';
import type { Endpoint, Page, Site } from './types.js';
import { mapLimit } from './util.js';

/** Endpoints and pages of one site are checked at most this many at a time, to go easy on it. */
const ENDPOINTS_IN_PARALLEL = 5;
const PAGES_IN_PARALLEL = 3;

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
           OR last_checked_at <= now() - make_interval(secs => CASE
                WHEN browser_check
                  OR EXISTS (SELECT 1 FROM pages p WHERE p.site_id = sites.id AND p.enabled AND p.browser_check)
                THEN greatest(check_interval_seconds, 60)
                ELSE check_interval_seconds END))
    ORDER BY last_checked_at NULLS FIRST
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  )
  RETURNING *`;

/** Runs in progress, by site id, so a manual check can wait for one that is already going. */
const inFlight = new Map<string, Promise<void>>();

function track(site: Site, force: boolean): Promise<void> {
  const run = checkSite(site, force).finally(() => inFlight.delete(site.id));
  inFlight.set(site.id, run);
  return run;
}

/**
 * Checks one site straight away and resolves once the results are stored: the main page, every
 * endpoint, every extra page and every collection, whose sources are reread too. If a check of
 * the site is already running, waits for that one instead of starting a second. Returns false
 * when the site does not exist or is paused.
 */
export async function checkSiteNow(siteId: string): Promise<boolean> {
  const running = inFlight.get(siteId);
  if (running) {
    await running;
    return true;
  }
  const site = await query<Site>('UPDATE sites SET last_checked_at = now() WHERE id = $1 AND enabled RETURNING *', [siteId]);
  if (site.length === 0) return false;
  // Another caller may have started one while the claim ran
  await (inFlight.get(siteId) ?? track(site[0], true));
  return true;
}

async function checkSite(site: Site, force = false): Promise<void> {
  try {
    const endpoints = await query<Endpoint>(
      'SELECT * FROM endpoints WHERE site_id = $1 AND enabled ORDER BY created_at',
      [site.id],
    );
    const pages = await query<Page>('SELECT * FROM pages WHERE site_id = $1 AND enabled ORDER BY created_at', [site.id]);
    const [page, endpointRuns, pageRuns] = await Promise.all([
      site.check_page ? runCheck(site) : Promise.resolve(null),
      mapLimit(endpoints, ENDPOINTS_IN_PARALLEL, async (endpoint): Promise<EndpointRun> => ({
        endpoint,
        result: await runEndpointCheck(endpoint, site.timeout_ms),
      })),
      mapLimit(pages, PAGES_IN_PARALLEL, async (p): Promise<PageRun> => ({
        page: p,
        result: await runCheck({ ...p, timeout_ms: site.timeout_ms }),
      })),
      // Collections store their own results; recordRun reads their state
      runCollections(site, force),
    ]);
    await recordRun(site.id, page, endpointRuns, pageRuns);
    for (const { page: p, result } of pageRuns) {
      if (!result.ok) console.log(`[check] ${site.name} / ${p.name} failed: ${result.error}`);
    }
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
      const due = await query<Site>(CLAIM_SQL, [free, [...inFlight.keys()]]);
      for (const site of due) {
        void track(site, false);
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
