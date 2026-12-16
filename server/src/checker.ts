import { sendAlert } from './alerts.js';
import { notifySiteStatus, partLine, type FailingPart, type SiteStatusAlert } from './notifications.js';
import { config } from './config.js';
import { pool } from './db.js';
import { runBrowserCheck } from './browser-check.js';
import { TimedRequestError, timedGet } from './timed-request.js';
import { shortUrl } from './util.js';
import type { CheckResult, Collection, Endpoint, Page, Site, SiteStatus } from './types.js';

export type { CheckResult } from './types.js';

type CheckTarget = Pick<
  Site,
  'url' | 'timeout_ms' | 'expected_status' | 'keyword' | 'browser_check' | 'wait_for_selector' | 'fail_on_page_errors'
>;

/** Checks the site once, with a real browser or a plain HTTP request. Never throws. */
export function runCheck(site: CheckTarget): Promise<CheckResult> {
  return site.browser_check ? runBrowserCheck(site) : runHttpCheck(site);
}

/** Requests the URL once, timing each phase, and decides whether the site is healthy. Never throws. */
async function runHttpCheck(site: CheckTarget): Promise<CheckResult> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), site.timeout_ms);

  try {
    const res = await timedGet(site.url, {
      signal: controller.signal,
      readBody: site.keyword !== null && site.keyword !== '',
      headers: { 'user-agent': 'SiteWatch/1.0 (uptime check)', accept: 'text/html,*/*;q=0.8' },
    });

    const responseMs = Math.round(performance.now() - started);
    const statusOk = site.expected_status !== null ? res.status === site.expected_status : res.status >= 200 && res.status < 300;
    const base = { statusCode: res.status, responseMs, timings: res.timings };

    if (!statusOk) return { ...base, ok: false, error: `Unexpected HTTP status ${res.status}` };
    if (site.keyword && !(res.body ?? '').includes(site.keyword)) {
      return { ...base, ok: false, error: `Page does not contain "${site.keyword}"` };
    }
    return { ...base, ok: true, error: null };
  } catch (err) {
    const timings = err instanceof TimedRequestError ? err.timings : null;
    if (controller.signal.aborted) {
      return { ok: false, statusCode: null, responseMs: site.timeout_ms, error: `Timed out after ${site.timeout_ms} ms`, timings };
    }
    return {
      ok: false,
      statusCode: null,
      responseMs: Math.round(performance.now() - started),
      error: err instanceof Error ? err.message : String(err),
      timings,
    };
  } finally {
    clearTimeout(timer);
  }
}

function formatDuration(ms: number): string {
  const totalMin = Math.max(1, Math.round(ms / 60_000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  return [days && `${days}d`, hours && `${hours}h`, mins && `${mins}m`].filter(Boolean).join(' ');
}

export interface EndpointRun {
  endpoint: Pick<Endpoint, 'id' | 'name'>;
  result: CheckResult;
}

export interface PageRun {
  page: Pick<Page, 'id' | 'name'>;
  result: CheckResult;
}

const TIMING_COLUMNS = 'redirect_ms, dns_ms, connect_ms, tls_ms, wait_ms, download_ms, render_ms';

function timingValues(r: CheckResult): (number | null)[] {
  const t = r.timings;
  return [t?.redirect_ms ?? null, t?.dns_ms ?? null, t?.connect_ms ?? null, t?.tls_ms ?? null, t?.wait_ms ?? null, t?.download_ms ?? null, t?.render_ms ?? null];
}

/** One more result for a component: down after FAILURE_THRESHOLD failures in a row, up on a success. */
function nextState(status: SiteStatus, failures: number, ok: boolean): { status: SiteStatus; failures: number } {
  if (ok) return { status: 'up', failures: 0 };
  const count = failures + 1;
  return { status: count >= config.failureThreshold ? 'down' : status, failures: count };
}

interface Component {
  /** Stable across runs, e.g. "api:<id>"; stored on the incident once alerted */
  key: string;
  kind: FailingPart['kind'];
  label: string;
  address: string;
  status: SiteStatus;
  failures: number;
  error: string | null;
  /** When the current run of failures began */
  since: () => Promise<Date | null>;
}

/**
 * Stores one scheduler run for a site (the page check, if on, and every enabled endpoint) and
 * moves the site through its state machine. The site is down while the page or any endpoint is
 * down, with one incident and one alert per outage. Alerts are sent after the transaction commits.
 */
export async function recordRun(
  siteId: string,
  page: CheckResult | null,
  endpointRuns: EndpointRun[],
  pageRuns: PageRun[] = [],
): Promise<void> {
  const client = await pool.connect();
  let alert: { title: string; details: string } | null = null;
  let notice: SiteStatusAlert | null = null;

  try {
    await client.query('BEGIN');

    const locked = await client.query<
      Pick<Site, 'name' | 'url' | 'status' | 'page_status' | 'consecutive_failures' | 'check_page'>
    >('SELECT name, url, status, page_status, consecutive_failures, check_page FROM sites WHERE id = $1 FOR UPDATE', [siteId]);
    const site = locked.rows[0];
    if (!site) {
      await client.query('ROLLBACK'); // deleted while the checks were running
      return;
    }

    // ---- the page itself
    let pageState = { status: site.check_page ? site.page_status : ('unknown' as SiteStatus), failures: site.consecutive_failures };
    if (page && site.check_page) {
      await client.query(
        `INSERT INTO checks (site_id, ok, status_code, response_ms, error, details, ${TIMING_COLUMNS})
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [siteId, page.ok, page.statusCode, page.responseMs, page.error, page.details ? JSON.stringify(page.details) : null, ...timingValues(page)],
      );
      pageState = nextState(site.page_status, site.consecutive_failures, page.ok);
    }

    // ---- endpoints
    for (const { endpoint, result } of endpointRuns) {
      const row = await client.query<Pick<Endpoint, 'status' | 'consecutive_failures'>>(
        'SELECT status, consecutive_failures FROM endpoints WHERE id = $1 AND site_id = $2 FOR UPDATE',
        [endpoint.id, siteId],
      );
      const current = row.rows[0];
      if (!current) continue; // deleted while it was being checked
      const next = nextState(current.status, current.consecutive_failures, result.ok);
      await client.query(
        'INSERT INTO endpoint_checks (endpoint_id, ok, status_code, response_ms, error) VALUES ($1, $2, $3, $4, $5)',
        [endpoint.id, result.ok, result.statusCode, result.responseMs, result.error],
      );
      await client.query(
        `UPDATE endpoints SET status = $2, consecutive_failures = $3, last_checked_at = now(),
                last_status_code = $4, last_response_ms = $5, last_error = $6
         WHERE id = $1`,
        [endpoint.id, next.status, next.failures, result.statusCode, result.responseMs, result.error],
      );
    }

    // ---- extra pages
    for (const { page: p, result } of pageRuns) {
      const row = await client.query<Pick<Page, 'status' | 'consecutive_failures'>>(
        'SELECT status, consecutive_failures FROM pages WHERE id = $1 AND site_id = $2 FOR UPDATE',
        [p.id, siteId],
      );
      const current = row.rows[0];
      if (!current) continue; // deleted while it was being checked
      const next = nextState(current.status, current.consecutive_failures, result.ok);
      await client.query(
        `INSERT INTO page_checks (page_id, ok, status_code, response_ms, error, details, ${TIMING_COLUMNS})
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [p.id, result.ok, result.statusCode, result.responseMs, result.error, result.details ? JSON.stringify(result.details) : null, ...timingValues(result)],
      );
      await client.query(
        `UPDATE pages SET status = $2, consecutive_failures = $3, last_checked_at = now(),
                last_status_code = $4, last_response_ms = $5, last_error = $6
         WHERE id = $1`,
        [p.id, next.status, next.failures, result.statusCode, result.responseMs, result.error],
      );
    }

    // ---- combined state
    const components: Component[] = [];
    if (site.check_page) {
      const failures = pageState.failures;
      components.push({
        key: 'page:site',
        kind: 'Page',
        label: 'Main page',
        address: shortUrl(site.url),
        status: pageState.status,
        failures,
        error: page?.error ?? null,
        since: async () =>
          (
            await client.query<{ t: Date | null }>(
              `SELECT min(checked_at) AS t FROM (
                 SELECT checked_at FROM checks WHERE site_id = $1 ORDER BY checked_at DESC LIMIT $2) recent`,
              [siteId, failures],
            )
          ).rows[0]?.t ?? null,
      });
    }
    const endpoints = await client.query<Pick<Endpoint, 'id' | 'name' | 'method' | 'url' | 'status' | 'consecutive_failures' | 'last_error'>>(
      'SELECT id, name, method, url, status, consecutive_failures, last_error FROM endpoints WHERE site_id = $1 AND enabled ORDER BY created_at',
      [siteId],
    );
    for (const e of endpoints.rows) {
      components.push({
        key: `api:${e.id}`,
        kind: 'API',
        label: e.name,
        address: `${e.method} ${shortUrl(e.url)}`,
        status: e.status,
        failures: e.consecutive_failures,
        error: e.last_error,
        since: async () =>
          (
            await client.query<{ t: Date | null }>(
              `SELECT min(checked_at) AS t FROM (
                 SELECT checked_at FROM endpoint_checks WHERE endpoint_id = $1 ORDER BY checked_at DESC LIMIT $2) recent`,
              [e.id, e.consecutive_failures],
            )
          ).rows[0]?.t ?? null,
      });
    }

    const extraPages = await client.query<Pick<Page, 'id' | 'name' | 'url' | 'status' | 'consecutive_failures' | 'last_error'>>(
      'SELECT id, name, url, status, consecutive_failures, last_error FROM pages WHERE site_id = $1 AND enabled ORDER BY created_at',
      [siteId],
    );
    for (const p of extraPages.rows) {
      components.push({
        key: `page:${p.id}`,
        kind: 'Page',
        label: p.name,
        address: shortUrl(p.url),
        status: p.status,
        failures: p.consecutive_failures,
        error: p.last_error,
        since: async () =>
          (
            await client.query<{ t: Date | null }>(
              `SELECT min(checked_at) AS t FROM (
                 SELECT checked_at FROM page_checks WHERE page_id = $1 ORDER BY checked_at DESC LIMIT $2) recent`,
              [p.id, p.consecutive_failures],
            )
          ).rows[0]?.t ?? null,
      });
    }
    const collections = await client.query<
      Pick<Collection, 'id' | 'name' | 'source_url' | 'path_prefixes' | 'status' | 'consecutive_failures' | 'last_error' | 'failing_since'>
    >(
      'SELECT id, name, source_url, path_prefixes, status, consecutive_failures, last_error, failing_since FROM collections WHERE site_id = $1 AND enabled ORDER BY created_at',
      [siteId],
    );
    for (const c of collections.rows) {
      components.push({
        key: `collection:${c.id}`,
        kind: 'Collection',
        label: c.name,
        address: c.path_prefixes.length > 0 ? `${c.path_prefixes.join(', ')} from ${shortUrl(c.source_url)}` : shortUrl(c.source_url),
        status: c.status,
        failures: c.consecutive_failures,
        error: c.last_error,
        since: async () => c.failing_since,
      });
    }

    const down = components.filter((c) => c.status === 'down');
    const status: SiteStatus = down.length > 0 ? 'down' : components.some((c) => c.status === 'up') ? 'up' : 'unknown';
    const partOf = (c: Component): FailingPart => ({ kind: c.kind, name: c.label, address: c.address, error: c.error ?? 'check failed' });
    const parts = down.map(partOf);
    const reasons = parts.map(partLine);

    if (status === 'down' && site.status !== 'down') {
      // The incident starts at the first of the consecutive failing checks of whatever went down
      const starts = (await Promise.all(down.map((c) => c.since()))).filter((t): t is Date => t !== null);
      const startedAt = starts.length > 0 ? new Date(Math.min(...starts.map((t) => t.getTime()))) : new Date();
      await client.query(
        `INSERT INTO incidents (site_id, started_at, reason, alerted_parts) VALUES ($1, $2, $3, $4)
         ON CONFLICT (site_id) WHERE resolved_at IS NULL DO NOTHING`,
        [siteId, startedAt, reasons.join('; ').slice(0, 1000), down.map((c) => c.key)],
      );
      alert = { title: `🔴 ${site.name} is down`, details: [site.url, ...reasons].join('\n') };
      notice = { type: 'down', site: { id: siteId, name: site.name, url: site.url }, parts, startedAt };
    } else if (status === 'down' && site.status === 'down') {
      // Still down: tell people about parts that started failing after the first alert
      const open = await client.query<{ id: number; started_at: Date; alerted_parts: string[] }>(
        'SELECT id, started_at, alerted_parts FROM incidents WHERE site_id = $1 AND resolved_at IS NULL FOR UPDATE',
        [siteId],
      );
      const incident = open.rows[0];
      const fresh = incident ? down.filter((c) => !incident.alerted_parts.includes(c.key)) : [];
      if (incident && incident.alerted_parts.length === 0) {
        // An outage from before parts were tracked: record what is failing without a message
        await client.query('UPDATE incidents SET alerted_parts = $2 WHERE id = $1', [incident.id, down.map((c) => c.key)]);
      } else if (incident && fresh.length > 0) {
        await client.query(
          `UPDATE incidents SET alerted_parts = alerted_parts || $2::text[], reason = left(concat_ws('; ', reason, $3::text), 1000)
           WHERE id = $1`,
          [incident.id, fresh.map((c) => c.key), fresh.map((c) => partLine(partOf(c))).join('; ')],
        );
        const freshParts = fresh.map(partOf);
        alert = { title: `🟠 ${site.name}: more parts failing`, details: [site.url, ...freshParts.map(partLine)].join('\n') };
        notice = {
          type: 'more',
          site: { id: siteId, name: site.name, url: site.url },
          parts: freshParts,
          stillFailing: down.length,
          startedAt: incident.started_at,
        };
      }
    } else if (status !== 'down' && site.status === 'down') {
      const resolved = await client.query<{ started_at: Date }>(
        'UPDATE incidents SET resolved_at = now() WHERE site_id = $1 AND resolved_at IS NULL RETURNING started_at',
        [siteId],
      );
      const startedAt = resolved.rows[0]?.started_at;
      const downtime = startedAt ? `\nDowntime: ${formatDuration(Date.now() - startedAt.getTime())}` : '';
      alert = { title: `✅ ${site.name} is back up`, details: `${site.url}${downtime}` };
      notice = {
        type: 'up',
        site: { id: siteId, name: site.name, url: site.url },
        downtime: startedAt ? formatDuration(Date.now() - startedAt.getTime()) : null,
      };
    }

    await client.query('UPDATE sites SET status = $2, page_status = $3, consecutive_failures = $4 WHERE id = $1', [
      siteId,
      status,
      pageState.status,
      pageState.failures,
    ]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  if (alert) await sendAlert(alert.title, alert.details);
  if (notice) await notifySiteStatus(notice);
}
