import { runCheck } from './checker.js';
import { config } from './config.js';
import { pool, query } from './db.js';
import { readSource, underPaths } from './source.js';
import type { Collection, Site } from './types.js';
import { mapLimit } from './util.js';

/**
 * Collections are pages listed in a sitemap or feed, such as blog posts. On its own schedule a
 * collection reads its source and checks, in this order of priority:
 *   1. pages that failed last time, so a failure is confirmed or cleared quickly,
 *   2. the newest pages, where problems with fresh content show up first,
 *   3. pages that just appeared in the source,
 *   4. a rotating batch of the pages checked longest ago, so every page gets its turn.
 * Between runs, failing pages (and a source that couldn't be read) are retried on every check
 * of the site, so alerts don't wait for the collection's own schedule.
 *
 * A collection is down when its source fails FAILURE_THRESHOLD reads in a row, lists no pages
 * under its paths, or any of its pages has failed FAILURE_THRESHOLD checks in a row.
 */

const NEWEST = 3;
const MAX_NEW_PER_RUN = 20;
const MAX_PAGES_PER_RUN = 50;
const PAGES_IN_PARALLEL = 4;

/** `force` rereads every source now instead of waiting for each collection's own schedule. */
export async function runCollections(
  site: Pick<Site, 'id' | 'name' | 'timeout_ms'>,
  force = false,
): Promise<void> {
  const collections = await query<Collection>(
    'SELECT * FROM collections WHERE site_id = $1 AND enabled ORDER BY created_at',
    [site.id],
  );
  if (collections.length === 0) return;

  // Claim the ones whose own schedule has come round
  const claimed = await query<{ id: string }>(
    `UPDATE collections SET last_checked_at = now()
     WHERE site_id = $1 AND enabled
       AND ($2 OR last_checked_at IS NULL OR last_checked_at <= now() - make_interval(secs => check_interval_seconds))
     RETURNING id`,
    [site.id, force],
  );
  const due = new Set(claimed.map((c) => c.id));

  for (const c of collections) {
    try {
      await runCollection(c, site.timeout_ms, due.has(c.id) || c.consecutive_failures > 0);
    } catch (err) {
      console.error(`[collection] ${site.name} / ${c.name} errored:`, err);
    }
  }
}

async function runCollection(c: Collection, timeoutMs: number, readSourceNow: boolean): Promise<void> {
  let sourceError: string | null = null;
  let fresh: string[] = [];

  if (readSourceNow) {
    try {
      const seen = new Set<string>();
      const entries = (await readSource(c.source_url, Math.max(timeoutMs, 15_000))).filter((e) => {
        if (!underPaths(e.url, c.path_prefixes) || seen.has(e.url)) return false;
        seen.add(e.url);
        return true;
      });
      if (entries.length === 0) {
        sourceError =
          c.path_prefixes.length > 0
            ? `The source lists no pages under ${c.path_prefixes.join(', ')}`
            : 'The source lists no pages';
      } else {
        fresh = await syncItems(
          c.id,
          entries.map((e) => e.url),
          entries.map((e) => e.publishedAt),
        );
      }
    } catch (err) {
      sourceError = err instanceof Error ? err.message : String(err);
    }
  }

  const sourceRead = readSourceNow && sourceError === null;
  const urls = await pickPages(c, sourceRead ? fresh : [], sourceRead);
  const results = await mapLimit(urls, PAGES_IN_PARALLEL, async (url) => ({
    url,
    result: await runCheck({
      url,
      timeout_ms: timeoutMs,
      expected_status: null,
      keyword: c.keyword,
      browser_check: false,
      wait_for_selector: null,
      fail_on_page_errors: false,
    }),
  }));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const { url, result } of results) {
      await client.query(
        `UPDATE collection_items SET
           last_checked_at = now(), ok = $3, status_code = $4, response_ms = $5, error = $6,
           consecutive_failures = CASE WHEN $3 THEN 0 ELSE consecutive_failures + 1 END,
           failing_since = CASE WHEN $3 THEN NULL ELSE COALESCE(failing_since, now()) END
         WHERE collection_id = $1 AND url = $2`,
        [c.id, url, result.ok, result.statusCode, result.responseMs, result.error],
      );
    }

    const sourceFailures = readSourceNow ? (sourceError ? c.consecutive_failures + 1 : 0) : c.consecutive_failures;
    const stats = (
      await client.query<{ total: number; broken: number; since: Date | null; url: string | null; error: string | null }>(
        `SELECT count(*)::int AS total,
                (count(*) FILTER (WHERE consecutive_failures >= $2))::int AS broken,
                min(failing_since) FILTER (WHERE consecutive_failures >= $2) AS since,
                (array_agg(url ORDER BY failing_since) FILTER (WHERE consecutive_failures >= $2))[1] AS url,
                (array_agg(error ORDER BY failing_since) FILTER (WHERE consecutive_failures >= $2))[1] AS error
         FROM collection_items WHERE collection_id = $1`,
        [c.id, config.failureThreshold],
      )
    ).rows[0];

    const sourceDown = sourceFailures >= config.failureThreshold;
    const down = sourceDown || stats.broken > 0;
    // Up once the source has been read and nothing is broken; otherwise the state stays as it was
    const status = down ? 'down' : sourceRead || (c.status !== 'unknown' && sourceFailures === 0) ? 'up' : c.status;

    let lastError: string | null = null;
    if (sourceDown) lastError = sourceError ?? c.last_error;
    else if (stats.broken > 0) {
      const path = stats.url ? new URL(stats.url).pathname : '';
      lastError = `${stats.broken} of ${stats.total} pages failing, e.g. ${path}: ${stats.error ?? 'check failed'}`;
    } else if (sourceError) lastError = sourceError; // not down yet, but worth showing

    await client.query(
      `UPDATE collections SET status = $2, consecutive_failures = $3, last_error = $4, item_count = $5,
              failing_since = CASE WHEN $6 THEN COALESCE(failing_since, $7, now()) ELSE NULL END
       WHERE id = $1`,
      [c.id, status, sourceFailures, lastError, stats.total, down, stats.since],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Stores the source's pages and drops ones it no longer lists. Returns the pages seen for the first time. */
async function syncItems(collectionId: string, urls: string[], dates: (Date | null)[]): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const upserted = await client.query<{ url: string; inserted: boolean }>(
      `INSERT INTO collection_items (collection_id, url, published_at, position)
       SELECT $1, u, p, n FROM unnest($2::text[], $3::timestamptz[], $4::int[]) AS t(u, p, n)
       ON CONFLICT (collection_id, url) DO UPDATE SET published_at = EXCLUDED.published_at, position = EXCLUDED.position
       RETURNING url, (xmax = 0) AS inserted`,
      [collectionId, urls, dates, urls.map((_, i) => i)],
    );
    await client.query('DELETE FROM collection_items WHERE collection_id = $1 AND url <> ALL($2::text[])', [collectionId, urls]);
    await client.query('COMMIT');
    return upserted.rows.filter((r) => r.inserted).map((r) => r.url);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function pickPages(c: Collection, fresh: string[], fullRun: boolean): Promise<string[]> {
  const picked = new Set<string>();
  const add = (urls: string[]) => {
    for (const u of urls) if (picked.size < MAX_PAGES_PER_RUN) picked.add(u);
  };
  const urlsOf = async (sql: string, params: unknown[]) => (await query<{ url: string }>(sql, params)).map((r) => r.url);

  add(await urlsOf('SELECT url FROM collection_items WHERE collection_id = $1 AND consecutive_failures > 0 ORDER BY failing_since', [c.id]));
  if (!fullRun) return [...picked];

  add(
    await urlsOf(
      `SELECT url FROM collection_items WHERE collection_id = $1
       ORDER BY published_at DESC NULLS LAST, position LIMIT $2`,
      [c.id, NEWEST],
    ),
  );
  add(fresh.slice(0, MAX_NEW_PER_RUN));
  const before = picked.size;
  for (const u of await urlsOf(
    `SELECT url FROM collection_items WHERE collection_id = $1
     ORDER BY last_checked_at NULLS FIRST, position LIMIT $2`,
    [c.id, c.batch_size + picked.size],
  )) {
    if (picked.size - before >= c.batch_size) break;
    add([u]);
  }
  return [...picked];
}
