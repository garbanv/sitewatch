import { Router } from 'express';
import type { QueryResultRow } from 'pg';
import { query, queryOne } from '../db.js';
import type { Collection, Page } from '../types.js';
import { checkSoon, rangeOf, UUID } from './shared.js';

/** Extra pages and collections (pages from a sitemap or feed) of a site. */
export const contentRouter = Router();

for (const param of ['id', 'pageId', 'collectionId']) {
  contentRouter.param(param, (_req, res, next, value) => {
    if (!UUID.test(value)) {
      res.status(404).json({ error: 'not found' });
      return;
    }
    next();
  });
}

const MAX_PAGES_PER_SITE = 20;
const MAX_COLLECTIONS_PER_SITE = 10;

type Parsed<T> = { value: Partial<T> } | { error: string };

/** An address, or a path resolved against the site's address, e.g. "/blog". */
function parseAddress(raw: unknown, siteUrl: string, field: string): { url: string } | { error: string } {
  if (typeof raw !== 'string' || !raw.trim()) return { error: `${field} is required` };
  let parsed: URL;
  try {
    parsed = new URL(raw.trim(), siteUrl);
  } catch {
    return { error: `${field} is not a valid address` };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { error: `${field} must start with http:// or https://` };
  return { url: parsed.toString() };
}

function parseName(b: Record<string, unknown>, out: { name?: string }, requireAll: boolean): string | null {
  if (b.name === undefined && !requireAll) return null;
  if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 100) return 'name must be 1-100 characters';
  out.name = b.name.trim();
  return null;
}

function parseOptionalText(b: Record<string, unknown>, key: string, max: number): { value?: string | null } | { error: string } {
  const v = b[key];
  if (v === undefined) return {};
  if (v === null || (typeof v === 'string' && !v.trim())) return { value: null };
  if (typeof v === 'string' && v.trim().length <= max) return { value: v.trim() };
  return { error: `${key} must be text of at most ${max} characters` };
}

function parseBool(b: Record<string, unknown>, key: string): { value?: boolean } | { error: string } {
  if (b[key] === undefined) return {};
  if (typeof b[key] !== 'boolean') return { error: `${key} must be true or false` };
  return { value: b[key] as boolean };
}

function parseInt(b: Record<string, unknown>, key: string, min: number, max: number, nullable: boolean): { value?: number | null } | { error: string } {
  const v = b[key];
  if (v === undefined) return {};
  if (v === null && nullable) return { value: null };
  if (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max) return { value: v };
  return { error: `${key} must be a whole number from ${min} to ${max}${nullable ? ', or null' : ''}` };
}

/** Assigns parsed values to `out`; returns the first error. */
function collect(out: Record<string, unknown>, parts: [string, { value?: unknown } | { error: string }][]): string | null {
  for (const [key, part] of parts) {
    if ('error' in part) return part.error;
    if ('value' in part) out[key] = part.value;
  }
  return null;
}

async function siteUrlOf(id: string): Promise<string | null> {
  return (await queryOne<{ url: string }>('SELECT url FROM sites WHERE id = $1', [id]))?.url ?? null;
}

/** Builds and runs an UPDATE from parsed values; column names come from the parsers, never the request. */
async function updateRow<T extends QueryResultRow>(table: 'pages' | 'collections', id: string, value: Record<string, unknown>, extra = ''): Promise<T | null> {
  const columns = Object.keys(value);
  const assignments = columns.map((c, i) => `${c} = $${i + 2}`);
  return queryOne<T>(
    `UPDATE ${table} SET ${[...assignments, 'consecutive_failures = 0', ...(extra ? [extra] : [])].join(', ')} WHERE id = $1 RETURNING *`,
    [id, ...columns.map((c) => value[c])],
  );
}

// ---- pages ----------------------------------------------------------------------------------

interface PageInput {
  name: string;
  url: string;
  expected_status: number | null;
  keyword: string | null;
  browser_check: boolean;
  wait_for_selector: string | null;
  fail_on_page_errors: boolean;
  enabled: boolean;
}

function parsePageInput(body: unknown, siteUrl: string, requireAll: boolean): Parsed<PageInput> {
  if (typeof body !== 'object' || body === null) return { error: 'body must be a JSON object' };
  const b = body as Record<string, unknown>;
  const out: Partial<PageInput> = {};
  const nameError = parseName(b, out, requireAll);
  if (nameError) return { error: nameError };
  if (b.url !== undefined || requireAll) {
    const addr = parseAddress(b.url, siteUrl, 'url');
    if ('error' in addr) return addr;
    out.url = addr.url;
  }
  const error = collect(out as Record<string, unknown>, [
    ['expected_status', parseInt(b, 'expected_status', 100, 599, true)],
    ['keyword', parseOptionalText(b, 'keyword', 300)],
    ['browser_check', parseBool(b, 'browser_check')],
    ['wait_for_selector', parseOptionalText(b, 'wait_for_selector', 300)],
    ['fail_on_page_errors', parseBool(b, 'fail_on_page_errors')],
    ['enabled', parseBool(b, 'enabled')],
  ]);
  return error ? { error } : { value: out };
}

contentRouter.get('/sites/:id/pages', async (req, res) => {
  const range = rangeOf(req);
  const rows = await query(
    `SELECT p.*, c.checks, c.uptime_pct, c.avg_ms, c.p95_ms, c.redirect_ms, c.dns_ms, c.connect_ms, c.tls_ms,
            c.wait_ms, c.download_ms, c.render_ms
     FROM pages p
     LEFT JOIN LATERAL (
       SELECT count(*)::int AS checks,
              (100.0 * count(*) FILTER (WHERE ok) / NULLIF(count(*), 0))::float8 AS uptime_pct,
              (avg(response_ms) FILTER (WHERE ok))::float8 AS avg_ms,
              (percentile_cont(0.95) WITHIN GROUP (ORDER BY response_ms) FILTER (WHERE ok))::float8 AS p95_ms,
              (avg(redirect_ms) FILTER (WHERE ok))::float8 AS redirect_ms, (avg(dns_ms) FILTER (WHERE ok))::float8 AS dns_ms,
              (avg(connect_ms) FILTER (WHERE ok))::float8 AS connect_ms, (avg(tls_ms) FILTER (WHERE ok))::float8 AS tls_ms,
              (avg(wait_ms) FILTER (WHERE ok))::float8 AS wait_ms, (avg(download_ms) FILTER (WHERE ok))::float8 AS download_ms,
              (avg(render_ms) FILTER (WHERE ok))::float8 AS render_ms
       FROM page_checks WHERE page_id = p.id AND checked_at > now() - $2::interval
     ) c ON true
     WHERE p.site_id = $1
     ORDER BY p.created_at`,
    [req.params.id, range.interval],
  );
  res.json({ range: range.key, pages: rows });
});

contentRouter.post('/sites/:id/pages', async (req, res) => {
  const siteUrl = await siteUrlOf(req.params.id);
  if (!siteUrl) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  const count = await queryOne<{ n: number }>('SELECT count(*)::int AS n FROM pages WHERE site_id = $1', [req.params.id]);
  if ((count?.n ?? 0) >= MAX_PAGES_PER_SITE) {
    res.status(400).json({ error: `a site can have at most ${MAX_PAGES_PER_SITE} extra pages` });
    return;
  }
  const parsed = parsePageInput(req.body, siteUrl, true);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const v = parsed.value;
  const page = await queryOne<Page>(
    `INSERT INTO pages (site_id, name, url, expected_status, keyword, browser_check, wait_for_selector, fail_on_page_errors, enabled)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6, false), $7, COALESCE($8, false), COALESCE($9, true))
     RETURNING *`,
    [
      req.params.id,
      v.name,
      v.url,
      v.expected_status ?? null,
      v.keyword ?? null,
      v.browser_check ?? null,
      v.wait_for_selector ?? null,
      v.fail_on_page_errors ?? null,
      v.enabled ?? null,
    ],
  );
  await checkSoon(req.params.id);
  res.status(201).json(page);
});

contentRouter.patch('/sites/:id/pages/:pageId', async (req, res) => {
  const siteUrl = await siteUrlOf(req.params.id);
  const existing = await queryOne('SELECT id FROM pages WHERE id = $1 AND site_id = $2', [req.params.pageId, req.params.id]);
  if (!siteUrl || !existing) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  const parsed = parsePageInput(req.body, siteUrl, false);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  if (Object.keys(parsed.value).length === 0) {
    res.status(400).json({ error: 'nothing to update' });
    return;
  }
  const page = await updateRow<Page>('pages', req.params.pageId, parsed.value);
  await checkSoon(req.params.id);
  res.json(page);
});

contentRouter.delete('/sites/:id/pages/:pageId', async (req, res) => {
  const deleted = await query('DELETE FROM pages WHERE id = $1 AND site_id = $2 RETURNING id', [req.params.pageId, req.params.id]);
  if (deleted.length === 0) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  await checkSoon(req.params.id);
  res.status(204).end();
});

// ---- collections ----------------------------------------------------------------------------

interface CollectionInput {
  name: string;
  source_url: string;
  path_prefixes: string[];
  keyword: string | null;
  check_interval_seconds: number;
  batch_size: number;
  enabled: boolean;
}

function parseCollectionInput(body: unknown, siteUrl: string, requireAll: boolean): Parsed<CollectionInput> {
  if (typeof body !== 'object' || body === null) return { error: 'body must be a JSON object' };
  const b = body as Record<string, unknown>;
  const out: Partial<CollectionInput> = {};
  const nameError = parseName(b, out, requireAll);
  if (nameError) return { error: nameError };
  if (b.source_url !== undefined || requireAll) {
    const addr = parseAddress(b.source_url, siteUrl, 'source_url');
    if ('error' in addr) return addr;
    out.source_url = addr.url;
  }
  if (b.path_prefixes !== undefined) {
    const list = b.path_prefixes;
    if (!Array.isArray(list) || list.length > 20 || list.some((p) => typeof p !== 'string' || p.length > 200)) {
      return { error: 'path_prefixes must be a list of at most 20 paths' };
    }
    const paths = (list as string[]).map((p) => p.trim()).filter(Boolean);
    const bad = paths.find((p) => !p.startsWith('/') || /\s/.test(p));
    if (bad) return { error: `"${bad}" is not a path; paths start with /, e.g. /blog` };
    out.path_prefixes = [...new Set(paths)];
  }
  const error = collect(out as Record<string, unknown>, [
    ['keyword', parseOptionalText(b, 'keyword', 300)],
    ['check_interval_seconds', parseInt(b, 'check_interval_seconds', 60, 2_592_000, false)],
    ['batch_size', parseInt(b, 'batch_size', 1, 50, false)],
    ['enabled', parseBool(b, 'enabled')],
  ]);
  return error ? { error } : { value: out };
}

contentRouter.get('/sites/:id/collections', async (req, res) => {
  const collections = await query<Collection>('SELECT * FROM collections WHERE site_id = $1 ORDER BY created_at', [req.params.id]);
  const out = [];
  for (const c of collections) {
    const counts = await queryOne<{ checked: number; failing: number }>(
      `SELECT (count(*) FILTER (WHERE last_checked_at IS NOT NULL))::int AS checked,
              (count(*) FILTER (WHERE consecutive_failures > 0))::int AS failing
       FROM collection_items WHERE collection_id = $1`,
      [c.id],
    );
    const failing = await query(
      `SELECT url, status_code, error, consecutive_failures, failing_since, last_checked_at
       FROM collection_items WHERE collection_id = $1 AND consecutive_failures > 0
       ORDER BY failing_since LIMIT 20`,
      [c.id],
    );
    const newest = await query(
      `SELECT url, published_at, ok, status_code, response_ms, error, last_checked_at
       FROM collection_items WHERE collection_id = $1
       ORDER BY published_at DESC NULLS LAST, position LIMIT 5`,
      [c.id],
    );
    out.push({ ...c, checked_count: counts?.checked ?? 0, failing_count: counts?.failing ?? 0, failing, newest });
  }
  res.json({ collections: out });
});

contentRouter.post('/sites/:id/collections', async (req, res) => {
  const siteUrl = await siteUrlOf(req.params.id);
  if (!siteUrl) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  const count = await queryOne<{ n: number }>('SELECT count(*)::int AS n FROM collections WHERE site_id = $1', [req.params.id]);
  if ((count?.n ?? 0) >= MAX_COLLECTIONS_PER_SITE) {
    res.status(400).json({ error: `a site can have at most ${MAX_COLLECTIONS_PER_SITE} collections` });
    return;
  }
  const parsed = parseCollectionInput(req.body, siteUrl, true);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const v = parsed.value;
  const collection = await queryOne<Collection>(
    `INSERT INTO collections (site_id, name, source_url, path_prefixes, keyword, check_interval_seconds, batch_size, enabled)
     VALUES ($1, $2, $3, COALESCE($4, '{}'::text[]), $5, COALESCE($6, 3600), COALESCE($7, 10), COALESCE($8, true))
     RETURNING *`,
    [
      req.params.id,
      v.name,
      v.source_url,
      v.path_prefixes ?? null,
      v.keyword ?? null,
      v.check_interval_seconds ?? null,
      v.batch_size ?? null,
      v.enabled ?? null,
    ],
  );
  await checkSoon(req.params.id);
  res.status(201).json(collection);
});

contentRouter.patch('/sites/:id/collections/:collectionId', async (req, res) => {
  const siteUrl = await siteUrlOf(req.params.id);
  const existing = await queryOne('SELECT id FROM collections WHERE id = $1 AND site_id = $2', [req.params.collectionId, req.params.id]);
  if (!siteUrl || !existing) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  const parsed = parseCollectionInput(req.body, siteUrl, false);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  if (Object.keys(parsed.value).length === 0) {
    res.status(400).json({ error: 'nothing to update' });
    return;
  }
  // New settings: read the source again on the next check
  const collection = await updateRow<Collection>('collections', req.params.collectionId, parsed.value, 'last_checked_at = NULL');
  await checkSoon(req.params.id);
  res.json(collection);
});

contentRouter.delete('/sites/:id/collections/:collectionId', async (req, res) => {
  const deleted = await query('DELETE FROM collections WHERE id = $1 AND site_id = $2 RETURNING id', [
    req.params.collectionId,
    req.params.id,
  ]);
  if (deleted.length === 0) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  await checkSoon(req.params.id);
  res.status(204).end();
});
