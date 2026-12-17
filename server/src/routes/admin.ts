import express, { type Request, Router } from 'express';
import { requireAdmin } from '../auth.js';
import { config } from '../config.js';
import { pool, query, queryOne } from '../db.js';
import { parseAssertions } from '../assertions.js';
import { isDiscordWebhook, maskWebhook, sendTest, type NotificationChannel } from '../notifications.js';
import type { Endpoint, HttpMethod, Site } from '../types.js';
import { checkSiteNow } from '../scheduler.js';
import { contentRouter } from './content.js';
import { checkSoon, rangeOf, UUID } from './shared.js';

/** Admin API used by the Next.js dashboard. Every route requires the ADMIN_TOKEN. */
export const adminRouter = Router();
adminRouter.use(requireAdmin);
adminRouter.use(express.json({ limit: '16kb' }));
// Extra pages and collections of a site
adminRouter.use(contentRouter);


adminRouter.param('channelId', (_req, res, next, id) => {
  if (!UUID.test(id)) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  next();
});

adminRouter.param('endpointId', (_req, res, next, id) => {
  if (!UUID.test(id)) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  next();
});

adminRouter.param('id', (_req, res, next, id) => {
  if (!UUID.test(id)) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  next();
});

// ---- helpers --------------------------------------------------------------------------------

function withSnippet(site: Site) {
  const snippet = `<script defer src="${config.publicUrl}/snippet.js" data-key="${site.public_key}"></script>`;
  return { ...site, snippet };
}

interface SiteInput {
  name: string;
  url: string;
  enabled: boolean;
  check_interval_seconds: number;
  timeout_ms: number;
  expected_status: number | null;
  keyword: string | null;
  lcp_threshold_ms: number;
  browser_check: boolean;
  wait_for_selector: string | null;
  fail_on_page_errors: boolean;
  check_page: boolean;
}

function parseSiteInput(body: unknown, requireAll: boolean): { value: Partial<SiteInput> } | { error: string } {
  if (typeof body !== 'object' || body === null) return { error: 'body must be a JSON object' };
  const b = body as Record<string, unknown>;
  const out: Partial<SiteInput> = {};

  if (b.name !== undefined || requireAll) {
    if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 100) {
      return { error: 'name must be 1-100 characters' };
    }
    out.name = b.name.trim();
  }

  if (b.url !== undefined || requireAll) {
    if (typeof b.url !== 'string') return { error: 'url is required' };
    let parsed: URL;
    try {
      parsed = new URL(b.url.trim());
    } catch {
      return { error: 'url is not a valid URL' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { error: 'url must start with http:// or https://' };
    }
    out.url = parsed.toString();
  }

  const integer = (key: 'check_interval_seconds' | 'timeout_ms' | 'lcp_threshold_ms', min: number, max: number) => {
    const v = b[key];
    if (v === undefined) return null;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
      return `${key} must be an integer between ${min} and ${max}`;
    }
    out[key] = v;
    return null;
  };
  const intError =
    integer('check_interval_seconds', 15, 2_592_000) ?? integer('timeout_ms', 1000, 60_000) ?? integer('lcp_threshold_ms', 500, 30_000);
  if (intError) return { error: intError };

  if (b.expected_status !== undefined) {
    if (b.expected_status === null) {
      out.expected_status = null;
    } else if (typeof b.expected_status === 'number' && Number.isInteger(b.expected_status) && b.expected_status >= 100 && b.expected_status <= 599) {
      out.expected_status = b.expected_status;
    } else {
      return { error: 'expected_status must be an HTTP status code (100-599) or null' };
    }
  }

  if (b.keyword !== undefined) {
    if (b.keyword === null || b.keyword === '') {
      out.keyword = null;
    } else if (typeof b.keyword === 'string' && b.keyword.length <= 200) {
      out.keyword = b.keyword;
    } else {
      return { error: 'keyword must be a string of at most 200 characters' };
    }
  }

  for (const key of ['enabled', 'browser_check', 'fail_on_page_errors', 'check_page'] as const) {
    if (b[key] === undefined) continue;
    if (typeof b[key] !== 'boolean') return { error: `${key} must be true or false` };
    out[key] = b[key];
  }

  if (b.wait_for_selector !== undefined) {
    if (b.wait_for_selector === null || (typeof b.wait_for_selector === 'string' && !b.wait_for_selector.trim())) {
      out.wait_for_selector = null;
    } else if (typeof b.wait_for_selector === 'string' && b.wait_for_selector.trim().length <= 300) {
      out.wait_for_selector = b.wait_for_selector.trim();
    } else {
      return { error: 'wait_for_selector must be a CSS selector of at most 300 characters' };
    }
  }

  return { value: out };
}

// ---- sites ----------------------------------------------------------------------------------

adminRouter.get('/sites', async (_req, res) => {
  const rows = await query(`
    SELECT s.id, s.name, s.url, s.enabled, s.status, s.perf_state, s.check_interval_seconds,
           s.last_checked_at, s.lcp_threshold_ms,
           c.uptime_pct, c.avg_response_ms,
           r.lcp_p75_ms,
           p.pulse,
           (SELECT count(*)::int FROM error_events e
             WHERE e.site_id = s.id AND e.received_at > now() - interval '24 hours') AS errors_24h
    FROM sites s
    LEFT JOIN LATERAL (
      -- 48 half-hour buckets ending with the current one, for the dashboard's 24h strip
      SELECT json_agg(json_build_object('t', b.t, 'total', b.total, 'ok', b.ok_count) ORDER BY b.t) AS pulse
      FROM (
        SELECT date_bin('30 minutes', checked_at, TIMESTAMPTZ '2001-01-01 00:00:00+00') AS t,
               count(*)::int AS total,
               (count(*) FILTER (WHERE ok))::int AS ok_count
        FROM checks
        WHERE site_id = s.id
          AND checked_at >= date_bin('30 minutes', now(), TIMESTAMPTZ '2001-01-01 00:00:00+00') - interval '1410 minutes'
        GROUP BY 1
      ) b
    ) p ON true
    LEFT JOIN LATERAL (
      SELECT (100.0 * count(*) FILTER (WHERE ok) / NULLIF(count(*), 0))::float8 AS uptime_pct,
             (avg(response_ms) FILTER (WHERE ok))::float8 AS avg_response_ms
      FROM checks WHERE site_id = s.id AND checked_at > now() - interval '24 hours'
    ) c ON true
    LEFT JOIN LATERAL (
      SELECT (percentile_cont(0.75) WITHIN GROUP (ORDER BY lcp_ms))::float8 AS lcp_p75_ms
      FROM rum_events WHERE site_id = s.id AND lcp_ms IS NOT NULL AND received_at > now() - interval '24 hours'
    ) r ON true
    ORDER BY lower(s.name)`);
  res.json(rows);
});

adminRouter.post('/sites', async (req, res) => {
  const parsed = parseSiteInput(req.body, true);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const v = parsed.value;
  const site = await queryOne<Site>(
    `INSERT INTO sites (name, url, enabled, check_interval_seconds, timeout_ms, expected_status, keyword, lcp_threshold_ms,
                        browser_check, wait_for_selector, fail_on_page_errors, check_page)
     VALUES ($1, $2, COALESCE($3, true), COALESCE($4, 60), COALESCE($5, 10000), $6, $7, COALESCE($8, 4000),
             COALESCE($9, false), $10, COALESCE($11, false), COALESCE($12, true))
     RETURNING *`,
    [
      v.name,
      v.url,
      v.enabled ?? null,
      v.check_interval_seconds ?? null,
      v.timeout_ms ?? null,
      v.expected_status ?? null,
      v.keyword ?? null,
      v.lcp_threshold_ms ?? null,
      v.browser_check ?? null,
      v.wait_for_selector ?? null,
      v.fail_on_page_errors ?? null,
      v.check_page ?? null,
    ],
  );
  res.status(201).json(withSnippet(site as Site));
});

adminRouter.get('/sites/:id', async (req, res) => {
  const site = await queryOne<Site>('SELECT * FROM sites WHERE id = $1', [req.params.id]);
  if (!site) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  res.json(withSnippet(site));
});

adminRouter.patch('/sites/:id', async (req, res) => {
  const parsed = parseSiteInput(req.body, false);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  // Column names come from parseSiteInput's fixed set of keys, never from the request itself
  const columns = Object.keys(parsed.value);
  if (columns.length === 0) {
    res.status(400).json({ error: 'nothing to update' });
    return;
  }
  const assignments = columns.map((column, i) => `${column} = $${i + 2}`);
  const values = columns.map((column) => parsed.value[column as keyof SiteInput]);

  // Resetting last_checked_at makes the next scheduler tick re-check the site right away
  const site = await queryOne<Site>(
    `UPDATE sites SET ${assignments.join(', ')}, last_checked_at = NULL WHERE id = $1 RETURNING *`,
    [req.params.id, ...values],
  );
  if (!site) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  res.json(withSnippet(site));
});

adminRouter.delete('/sites/:id', async (req, res) => {
  const deleted = await query('DELETE FROM sites WHERE id = $1 RETURNING id', [req.params.id]);
  if (deleted.length === 0) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  res.status(204).end();
});

/** Runs a full check of the site now and answers once the results are stored. */
adminRouter.post('/sites/:id/check', async (req, res) => {
  const site = await queryOne<Pick<Site, 'enabled'>>('SELECT enabled FROM sites WHERE id = $1', [req.params.id]);
  if (!site) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  if (!site.enabled || !(await checkSiteNow(req.params.id))) {
    res.status(409).json({ error: 'This site is paused. Turn checks back on to run one.' });
    return;
  }
  res.status(204).end();
});

// ---- uptime checks --------------------------------------------------------------------------

adminRouter.get('/sites/:id/checks', async (req, res) => {
  const range = rangeOf(req);
  const id = req.params.id;

  const summary = await queryOne(
    `SELECT count(*)::int AS total,
            (100.0 * count(*) FILTER (WHERE ok) / NULLIF(count(*), 0))::float8 AS uptime_pct,
            (avg(response_ms) FILTER (WHERE ok))::float8 AS avg_ms,
            (percentile_cont(0.95) WITHIN GROUP (ORDER BY response_ms) FILTER (WHERE ok))::float8 AS p95_ms
     FROM checks WHERE site_id = $1 AND checked_at > now() - $2::interval`,
    [id, range.interval],
  );

  const series = await query(
    `SELECT date_bin($3::interval, checked_at, TIMESTAMPTZ '2001-01-01 00:00:00+00') AS t,
            count(*)::int AS total,
            (count(*) FILTER (WHERE ok))::int AS ok_count,
            (avg(response_ms) FILTER (WHERE ok))::float8 AS avg_ms,
            max(response_ms)::int AS max_ms
     FROM checks WHERE site_id = $1 AND checked_at > now() - $2::interval
     GROUP BY 1 ORDER BY 1`,
    [id, range.interval, range.bucket],
  );

  // Average time per phase over passing checks, and the phases of the latest timed check
  const phases = await queryOne(
    `SELECT count(*)::int AS samples,
            avg(redirect_ms)::float8 AS redirect_ms, avg(dns_ms)::float8 AS dns_ms,
            avg(connect_ms)::float8 AS connect_ms, avg(tls_ms)::float8 AS tls_ms,
            avg(wait_ms)::float8 AS wait_ms, avg(download_ms)::float8 AS download_ms,
            avg(render_ms)::float8 AS render_ms
     FROM checks WHERE site_id = $1 AND ok AND wait_ms IS NOT NULL AND checked_at > now() - $2::interval`,
    [id, range.interval],
  );
  const latestTimed = await queryOne(
    `SELECT checked_at, ok, response_ms, redirect_ms, dns_ms, connect_ms, tls_ms, wait_ms, download_ms, render_ms
     FROM checks WHERE site_id = $1 AND (dns_ms IS NOT NULL OR redirect_ms IS NOT NULL)
     ORDER BY checked_at DESC LIMIT 1`,
    [id],
  );

  const recentFailures = await query(
    `SELECT checked_at, status_code, response_ms, error, details, redirect_ms, dns_ms, connect_ms, tls_ms, wait_ms, download_ms, render_ms
     FROM checks WHERE site_id = $1 AND NOT ok AND checked_at > now() - $2::interval
     ORDER BY checked_at DESC LIMIT 10`,
    [id, range.interval],
  );

  // What the most recent browser check saw, passed or not, so warnings show even while the site is up
  const latestBrowserCheck = await queryOne(
    `SELECT checked_at, ok, status_code, response_ms, error, details
     FROM checks WHERE site_id = $1 AND details IS NOT NULL
     ORDER BY checked_at DESC LIMIT 1`,
    [id],
  );

  res.json({
    range: range.key,
    bucket_ms: range.bucketMs,
    summary,
    series,
    phases,
    latest_timed: latestTimed,
    recent_failures: recentFailures,
    latest_browser_check: latestBrowserCheck,
  });
});

adminRouter.get('/sites/:id/incidents', async (req, res) => {
  const rows = await query(
    `SELECT id, started_at, resolved_at, reason
     FROM incidents WHERE site_id = $1 ORDER BY started_at DESC LIMIT 20`,
    [req.params.id],
  );
  res.json(rows);
});

// ---- real user monitoring -------------------------------------------------------------------

adminRouter.get('/sites/:id/rum', async (req, res) => {
  const range = rangeOf(req);
  const id = req.params.id;
  const p75 = (column: string) => `(percentile_cont(0.75) WITHIN GROUP (ORDER BY ${column}))::float8`;

  const summary = await queryOne(
    `SELECT count(*)::int AS samples,
            ${p75('ttfb_ms')} AS ttfb_p75, ${p75('fcp_ms')} AS fcp_p75, ${p75('lcp_ms')} AS lcp_p75,
            ${p75('inp_ms')} AS inp_p75, ${p75('cls')} AS cls_p75, ${p75('load_ms')} AS load_p75
     FROM rum_events WHERE site_id = $1 AND received_at > now() - $2::interval`,
    [id, range.interval],
  );

  const series = await query(
    `SELECT date_bin($3::interval, received_at, TIMESTAMPTZ '2001-01-01 00:00:00+00') AS t,
            count(*)::int AS samples, ${p75('lcp_ms')} AS lcp_p75
     FROM rum_events WHERE site_id = $1 AND received_at > now() - $2::interval
     GROUP BY 1 ORDER BY 1`,
    [id, range.interval, range.bucket],
  );

  const pages = await query(
    `SELECT path, count(*)::int AS samples,
            ${p75('ttfb_ms')} AS ttfb_p75, ${p75('lcp_ms')} AS lcp_p75,
            ${p75('inp_ms')} AS inp_p75, ${p75('cls')} AS cls_p75
     FROM rum_events WHERE site_id = $1 AND received_at > now() - $2::interval
     GROUP BY path ORDER BY count(*) DESC LIMIT 20`,
    [id, range.interval],
  );

  const devices = await query(
    `SELECT device, count(*)::int AS samples, ${p75('lcp_ms')} AS lcp_p75
     FROM rum_events WHERE site_id = $1 AND received_at > now() - $2::interval
     GROUP BY device ORDER BY count(*) DESC`,
    [id, range.interval],
  );

  res.json({ range: range.key, bucket_ms: range.bucketMs, summary, series, pages, devices });
});

// ---- errors ---------------------------------------------------------------------------------

adminRouter.get('/sites/:id/errors', async (req, res) => {
  const range = rangeOf(req);
  const id = req.params.id;

  const groups = await query(
    `WITH grouped AS (
       SELECT fingerprint, count(*)::int AS count, max(received_at) AS last_seen
       FROM error_events
       WHERE site_id = $1 AND received_at > now() - $2::interval
       GROUP BY fingerprint
       ORDER BY max(received_at) DESC
       LIMIT 50
     )
     SELECT g.fingerprint, g.count, g.last_seen,
            (SELECT min(received_at) FROM error_events x
              WHERE x.site_id = $1 AND x.fingerprint = g.fingerprint) AS first_seen,
            latest.message, latest.stack, latest.page_url
     FROM grouped g
     JOIN LATERAL (
       SELECT message, stack, page_url FROM error_events x
       WHERE x.site_id = $1 AND x.fingerprint = g.fingerprint
       ORDER BY received_at DESC LIMIT 1
     ) latest ON true
     ORDER BY g.last_seen DESC`,
    [id, range.interval],
  );

  const series = await query(
    `SELECT date_bin($3::interval, received_at, TIMESTAMPTZ '2001-01-01 00:00:00+00') AS t, count(*)::int AS count
     FROM error_events WHERE site_id = $1 AND received_at > now() - $2::interval
     GROUP BY 1 ORDER BY 1`,
    [id, range.interval, range.bucket],
  );

  const total = groups.reduce((sum, g) => sum + (g.count as number), 0);
  res.json({ range: range.key, bucket_ms: range.bucketMs, total, groups, series });
});

// ---- API endpoints ------------------------------------------------------------------------------

/** Header values are secrets (tokens, keys): the dashboard only ever sees this in their place. */
export const MASK = '••••••';
const METHODS: HttpMethod[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const MAX_ENDPOINTS_PER_SITE = 50;

interface EndpointInput {
  name: string;
  method: HttpMethod;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  expected_status: number | null;
  assertions: string[];
  max_response_ms: number | null;
  enabled: boolean;
}

function maskHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.keys(headers).map((name) => [name, MASK]));
}

function publicEndpoint<T extends { headers: Record<string, string> }>(endpoint: T): T {
  return { ...endpoint, headers: maskHeaders(endpoint.headers) };
}

/**
 * Validates a create (requireAll) or partial update. `existingHeaders` lets a masked value
 * coming back from the dashboard keep the stored secret.
 */
function parseEndpointInput(
  body: unknown,
  requireAll: boolean,
  existingHeaders: Record<string, string> = {},
): { value: Partial<EndpointInput> } | { error: string } {
  if (typeof body !== 'object' || body === null) return { error: 'body must be a JSON object' };
  const b = body as Record<string, unknown>;
  const out: Partial<EndpointInput> = {};

  if (b.name !== undefined || requireAll) {
    if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 100) return { error: 'name must be 1-100 characters' };
    out.name = b.name.trim();
  }
  if (b.method !== undefined) {
    if (typeof b.method !== 'string' || !METHODS.includes(b.method.toUpperCase() as HttpMethod)) {
      return { error: `method must be one of ${METHODS.join(', ')}` };
    }
    out.method = b.method.toUpperCase() as HttpMethod;
  }
  if (b.url !== undefined || requireAll) {
    if (typeof b.url !== 'string') return { error: 'url is required' };
    let parsed: URL;
    try {
      parsed = new URL(b.url.trim());
    } catch {
      return { error: 'url is not a valid URL' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { error: 'url must start with http:// or https://' };
    out.url = parsed.toString();
  }
  if (b.headers !== undefined) {
    if (typeof b.headers !== 'object' || b.headers === null || Array.isArray(b.headers)) {
      return { error: 'headers must be an object of name: value' };
    }
    const entries = Object.entries(b.headers as Record<string, unknown>);
    if (entries.length > 20) return { error: 'at most 20 headers' };
    const headers: Record<string, string> = {};
    for (const [name, value] of entries) {
      if (!HEADER_NAME.test(name)) return { error: `"${name}" is not a valid header name` };
      if (typeof value !== 'string' || value.length > 4000 || /[\r\n]/.test(value)) {
        return { error: `header ${name} must be a single line of at most 4000 characters` };
      }
      if (value === MASK) {
        const kept = Object.entries(existingHeaders).find(([n]) => n.toLowerCase() === name.toLowerCase());
        if (!kept) return { error: `enter a value for header ${name}` };
        headers[name] = kept[1];
      } else {
        headers[name] = value;
      }
    }
    out.headers = headers;
  }
  if (b.body !== undefined) {
    if (b.body === null || b.body === '') out.body = null;
    else if (typeof b.body === 'string' && b.body.length <= 20_000) out.body = b.body;
    else return { error: 'body must be text of at most 20000 characters' };
  }
  if (b.expected_status !== undefined) {
    if (b.expected_status === null) out.expected_status = null;
    else if (typeof b.expected_status === 'number' && Number.isInteger(b.expected_status) && b.expected_status >= 100 && b.expected_status <= 599) {
      out.expected_status = b.expected_status;
    } else return { error: 'expected_status must be an HTTP status code (100-599) or null' };
  }
  if (b.max_response_ms !== undefined) {
    if (b.max_response_ms === null) out.max_response_ms = null;
    else if (typeof b.max_response_ms === 'number' && Number.isInteger(b.max_response_ms) && b.max_response_ms >= 50 && b.max_response_ms <= 60_000) {
      out.max_response_ms = b.max_response_ms;
    } else return { error: 'max_response_ms must be between 50 and 60000, or null' };
  }
  if (b.assertions !== undefined) {
    if (!Array.isArray(b.assertions) || b.assertions.length > 20 || b.assertions.some((a) => typeof a !== 'string' || a.length > 300)) {
      return { error: 'assertions must be a list of at most 20 lines of up to 300 characters' };
    }
    const lines = (b.assertions as string[]).map((a) => a.trim()).filter(Boolean);
    const parsed = parseAssertions(lines);
    if ('error' in parsed) return { error: parsed.error };
    out.assertions = lines;
  }
  if (b.enabled !== undefined) {
    if (typeof b.enabled !== 'boolean') return { error: 'enabled must be true or false' };
    out.enabled = b.enabled;
  }
  return { value: out };
}


adminRouter.get('/sites/:id/endpoints', async (req, res) => {
  const range = rangeOf(req);
  const rows = await query<Endpoint & { checks: number; uptime_pct: number | null; avg_ms: number | null }>(
    `SELECT e.*, c.checks, c.uptime_pct, c.avg_ms
     FROM endpoints e
     LEFT JOIN LATERAL (
       SELECT count(*)::int AS checks,
              (100.0 * count(*) FILTER (WHERE ok) / NULLIF(count(*), 0))::float8 AS uptime_pct,
              (avg(response_ms) FILTER (WHERE ok))::float8 AS avg_ms
       FROM endpoint_checks WHERE endpoint_id = e.id AND checked_at > now() - $2::interval
     ) c ON true
     WHERE e.site_id = $1
     ORDER BY e.created_at`,
    [req.params.id, range.interval],
  );
  res.json({ range: range.key, endpoints: rows.map(publicEndpoint) });
});

adminRouter.post('/sites/:id/endpoints', async (req, res) => {
  const site = await queryOne('SELECT id FROM sites WHERE id = $1', [req.params.id]);
  if (!site) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  const count = await queryOne<{ n: number }>('SELECT count(*)::int AS n FROM endpoints WHERE site_id = $1', [req.params.id]);
  if ((count?.n ?? 0) >= MAX_ENDPOINTS_PER_SITE) {
    res.status(400).json({ error: `a site can have at most ${MAX_ENDPOINTS_PER_SITE} endpoints` });
    return;
  }
  const parsed = parseEndpointInput(req.body, true);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const v = parsed.value;
  const endpoint = await queryOne<Endpoint>(
    `INSERT INTO endpoints (site_id, name, method, url, headers, body, expected_status, assertions, max_response_ms, enabled)
     VALUES ($1, $2, COALESCE($3, 'GET'), $4, COALESCE($5::jsonb, '{}'::jsonb), $6, $7, COALESCE($8::jsonb, '[]'::jsonb), $9, COALESCE($10, true))
     RETURNING *`,
    [
      req.params.id,
      v.name,
      v.method ?? null,
      v.url,
      v.headers ? JSON.stringify(v.headers) : null,
      v.body ?? null,
      v.expected_status ?? null,
      v.assertions ? JSON.stringify(v.assertions) : null,
      v.max_response_ms ?? null,
      v.enabled ?? null,
    ],
  );
  await checkSoon(req.params.id);
  res.status(201).json(publicEndpoint(endpoint as Endpoint));
});

adminRouter.patch('/sites/:id/endpoints/:endpointId', async (req, res) => {
  const existing = await queryOne<Endpoint>('SELECT * FROM endpoints WHERE id = $1 AND site_id = $2', [
    req.params.endpointId,
    req.params.id,
  ]);
  if (!existing) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  const parsed = parseEndpointInput(req.body, false, existing.headers);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  // Column names come from parseEndpointInput's fixed set of keys, never from the request itself
  const columns = Object.keys(parsed.value) as (keyof EndpointInput)[];
  if (columns.length === 0) {
    res.status(400).json({ error: 'nothing to update' });
    return;
  }
  const values = columns.map((c) => {
    const value = parsed.value[c];
    return c === 'headers' || c === 'assertions' ? JSON.stringify(value) : value;
  });
  const assignments = columns.map((c, i) => `${c} = $${i + 2}`);
  // The failure count starts over with new settings; the up/down state stays until the next check
  const endpoint = await queryOne<Endpoint>(
    `UPDATE endpoints SET ${assignments.join(', ')}, consecutive_failures = 0
     WHERE id = $1 RETURNING *`,
    [req.params.endpointId, ...values],
  );
  await checkSoon(req.params.id);
  res.json(publicEndpoint(endpoint as Endpoint));
});

adminRouter.delete('/sites/:id/endpoints/:endpointId', async (req, res) => {
  const deleted = await query('DELETE FROM endpoints WHERE id = $1 AND site_id = $2 RETURNING id', [
    req.params.endpointId,
    req.params.id,
  ]);
  if (deleted.length === 0) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  await checkSoon(req.params.id);
  res.status(204).end();
});

// ---- notification channels -------------------------------------------------------------------

const MAX_CHANNELS = 20;

type ChannelRow = NotificationChannel & { site_ids: string[] };

/** Channels with the ids of the sites each covers when it does not cover all of them. */
const CHANNELS_SQL = `
  SELECT c.*, COALESCE(array_agg(s.site_id) FILTER (WHERE s.site_id IS NOT NULL), '{}') AS site_ids
  FROM notification_channels c
  LEFT JOIN notification_channel_sites s ON s.channel_id = c.id`;

const loadChannel = (id: string) => queryOne<ChannelRow>(`${CHANNELS_SQL} WHERE c.id = $1 GROUP BY c.id`, [id]);

/** What the dashboard sees: the webhook address only in masked form. */
function publicChannel(channel: ChannelRow) {
  const { webhook_url, ...rest } = channel;
  return { ...rest, webhook_hint: maskWebhook(webhook_url) };
}

interface ChannelInput {
  name: string;
  webhook_url: string;
  enabled: boolean;
  all_sites: boolean;
}

function parseChannelInput(
  body: unknown,
  requireAll: boolean,
): { value: Partial<ChannelInput>; siteIds?: string[] } | { error: string } {
  if (typeof body !== 'object' || body === null) return { error: 'body must be a JSON object' };
  const b = body as Record<string, unknown>;
  const out: Partial<ChannelInput> = {};

  if (b.name !== undefined || requireAll) {
    if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 100) {
      return { error: 'name must be 1-100 characters' };
    }
    out.name = b.name.trim();
  }
  if (b.webhook_url !== undefined || requireAll) {
    const url = typeof b.webhook_url === 'string' ? b.webhook_url.trim() : '';
    if (!isDiscordWebhook(url)) {
      return { error: 'That is not a Discord webhook address. It starts with https://discord.com/api/webhooks/' };
    }
    out.webhook_url = url;
  }
  if (b.enabled !== undefined) {
    if (typeof b.enabled !== 'boolean') return { error: 'enabled must be true or false' };
    out.enabled = b.enabled;
  }
  if (b.all_sites !== undefined) {
    if (typeof b.all_sites !== 'boolean') return { error: 'all_sites must be true or false' };
    out.all_sites = b.all_sites;
  }
  let siteIds: string[] | undefined;
  if (b.site_ids !== undefined) {
    if (!Array.isArray(b.site_ids) || !b.site_ids.every((id) => typeof id === 'string' && UUID.test(id))) {
      return { error: 'site_ids must be a list of site ids' };
    }
    siteIds = [...new Set(b.site_ids as string[])];
  }
  return { value: out, siteIds };
}

/** Saves a channel's columns and, when given, the sites it covers, in one transaction. */
async function saveChannel(
  id: string | null,
  value: Partial<ChannelInput>,
  siteIds: string[] | undefined,
): Promise<{ id: string } | { error: string; status: number }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let channelId = id;
    if (channelId === null) {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO notification_channels (name, webhook_url, enabled, all_sites)
         VALUES ($1, $2, COALESCE($3, true), COALESCE($4, true)) RETURNING id`,
        [value.name, value.webhook_url, value.enabled ?? null, value.all_sites ?? null],
      );
      channelId = inserted.rows[0].id;
    } else {
      // Column names come from parseChannelInput's fixed set of keys, never from the request itself
      const columns = Object.keys(value) as (keyof ChannelInput)[];
      const assignments = columns.map((c, i) => `${c} = $${i + 2}`);
      // A new webhook address starts with a clean delivery record
      if (columns.includes('webhook_url')) assignments.push('last_sent_at = NULL', 'last_error = NULL');
      const updated = await client.query(
        `UPDATE notification_channels SET ${assignments.length > 0 ? assignments.join(', ') : 'id = id'}
         WHERE id = $1 RETURNING id`,
        [channelId, ...columns.map((c) => value[c])],
      );
      if (updated.rowCount === 0) {
        await client.query('ROLLBACK');
        return { error: 'not found', status: 404 };
      }
    }
    if (siteIds !== undefined) {
      await client.query('DELETE FROM notification_channel_sites WHERE channel_id = $1', [channelId]);
      const added = await client.query(
        `INSERT INTO notification_channel_sites (channel_id, site_id)
         SELECT $1, id FROM sites WHERE id = ANY($2::uuid[])`,
        [channelId, siteIds],
      );
      if (added.rowCount !== siteIds.length) {
        await client.query('ROLLBACK');
        return { error: 'One of the chosen sites no longer exists. Reload the page and try again.', status: 400 };
      }
    }
    await client.query('COMMIT');
    return { id: channelId };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

adminRouter.get('/notifications', async (_req, res) => {
  const rows = await query<ChannelRow>(`${CHANNELS_SQL} GROUP BY c.id ORDER BY c.created_at`);
  res.json(rows.map(publicChannel));
});

adminRouter.post('/notifications', async (req, res) => {
  const count = await queryOne<{ n: number }>('SELECT count(*)::int AS n FROM notification_channels');
  if ((count?.n ?? 0) >= MAX_CHANNELS) {
    res.status(400).json({ error: `you can have at most ${MAX_CHANNELS} notification channels` });
    return;
  }
  const parsed = parseChannelInput(req.body, true);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const saved = await saveChannel(null, parsed.value, parsed.siteIds);
  if ('error' in saved) {
    res.status(saved.status).json({ error: saved.error });
    return;
  }
  res.status(201).json(publicChannel((await loadChannel(saved.id)) as ChannelRow));
});

adminRouter.patch('/notifications/:id', async (req, res) => {
  const parsed = parseChannelInput(req.body, false);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  if (Object.keys(parsed.value).length === 0 && parsed.siteIds === undefined) {
    res.status(400).json({ error: 'nothing to update' });
    return;
  }
  const saved = await saveChannel(req.params.id, parsed.value, parsed.siteIds);
  if ('error' in saved) {
    res.status(saved.status).json({ error: saved.error });
    return;
  }
  res.json(publicChannel((await loadChannel(saved.id)) as ChannelRow));
});

adminRouter.delete('/notifications/:id', async (req, res) => {
  const deleted = await query('DELETE FROM notification_channels WHERE id = $1 RETURNING id', [req.params.id]);
  if (deleted.length === 0) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  res.status(204).end();
});

adminRouter.post('/notifications/:id/test', async (req, res) => {
  const channel = await loadChannel(req.params.id);
  if (!channel) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  const sites = channel.all_sites
    ? []
    : await query<{ name: string }>('SELECT name FROM sites WHERE id = ANY($1::uuid[]) ORDER BY name', [channel.site_ids]);
  const error = await sendTest(channel, sites.map((s) => s.name));
  if (error) {
    res.status(502).json({ error });
    return;
  }
  res.json({ ok: true });
});

// ---- notification channels of one site ---------------------------------------------------------

/** Every channel, and whether it alerts for this site. Webhook addresses are left out entirely. */
adminRouter.get('/sites/:id/notifications', async (req, res) => {
  const site = await queryOne('SELECT 1 FROM sites WHERE id = $1', [req.params.id]);
  if (!site) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  const rows = await query(
    `SELECT c.id, c.name, c.enabled, c.all_sites, c.last_error, c.last_sent_at,
            (c.all_sites OR s.site_id IS NOT NULL) AS covers_site
     FROM notification_channels c
     LEFT JOIN notification_channel_sites s ON s.channel_id = c.id AND s.site_id = $1
     ORDER BY c.created_at`,
    [req.params.id],
  );
  res.json(rows);
});

/** Turns a channel's alerts for this site on or off. Channels for all sites are changed on their own page. */
adminRouter.put('/sites/:id/notifications/:channelId', async (req, res) => {
  const on = (req.body as { on?: unknown } | undefined)?.on;
  if (typeof on !== 'boolean') {
    res.status(400).json({ error: 'on must be true or false' });
    return;
  }
  const channel = await queryOne<{ all_sites: boolean; name: string }>(
    'SELECT all_sites, name FROM notification_channels WHERE id = $1',
    [req.params.channelId],
  );
  const site = await queryOne('SELECT 1 FROM sites WHERE id = $1', [req.params.id]);
  if (!channel || !site) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  if (channel.all_sites) {
    res.status(400).json({ error: `${channel.name} alerts for all sites. Change that on the Notifications page.` });
    return;
  }
  await query(
    on
      ? 'INSERT INTO notification_channel_sites (channel_id, site_id) VALUES ($1, $2) ON CONFLICT DO NOTHING'
      : 'DELETE FROM notification_channel_sites WHERE channel_id = $1 AND site_id = $2',
    [req.params.channelId, req.params.id],
  );
  res.status(204).end();
});
