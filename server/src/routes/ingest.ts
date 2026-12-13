import cors from 'cors';
import express, { type Request, type Response, Router } from 'express';
import { config } from '../config.js';
import { sendAlert } from '../alerts.js';
import { query, queryOne } from '../db.js';
import { fingerprint } from '../fingerprint.js';

/**
 * Public endpoints called by the browser snippet. They are protected by the site's public key,
 * an Origin check, a small per-key rate limit and strict input clamping. The key is visible in
 * page source, so this keeps accidents and casual spam out; it is not a security boundary.
 */
export const ingestRouter = Router();

ingestRouter.use(cors({ origin: true, methods: ['POST', 'OPTIONS'], maxAge: 86_400 }));
// sendBeacon sends text/plain (avoids a CORS preflight), so parse both as JSON
ingestRouter.use(express.json({ limit: '16kb', type: ['application/json', 'text/plain'] }));

interface IngestSite {
  id: string;
  name: string;
  hostname: string;
}

const siteCache = new Map<string, { site: IngestSite | null; expires: number }>();

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

async function lookupSite(key: string): Promise<IngestSite | null> {
  const hit = siteCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.site;

  const row = await queryOne<{ id: string; name: string; url: string }>(
    'SELECT id, name, url FROM sites WHERE public_key = $1',
    [key],
  );
  const site = row ? { id: row.id, name: row.name, hostname: hostnameOf(row.url) } : null;
  if (siteCache.size > 5000) siteCache.clear();
  siteCache.set(key, { site, expires: Date.now() + (site ? 60_000 : 30_000) });
  return site;
}

/** Accepts the site's own hostname and its subdomains, ignoring a leading "www.". */
function originAllowed(origin: string | undefined, siteHostname: string): boolean {
  if (!origin) return true; // non-browser client (curl, server-side); cannot be verified anyway
  try {
    const host = new URL(origin).hostname.toLowerCase().replace(/^www\./, '');
    const expected = siteHostname.replace(/^www\./, '');
    return host === expected || host.endsWith(`.${expected}`);
  } catch {
    return false;
  }
}

const LIMITS = { rum: 600, error: 120 } as const; // events per minute per site
const windows = new Map<string, { start: number; count: number }>();

function withinRateLimit(bucket: string, limit: number): boolean {
  const now = Date.now();
  const entry = windows.get(bucket);
  if (!entry || now - entry.start >= 60_000) {
    windows.set(bucket, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= limit;
}

async function authorize(
  req: Request,
  res: Response,
  key: unknown,
  kind: keyof typeof LIMITS,
): Promise<IngestSite | null> {
  if (typeof key !== 'string' || !/^[a-f0-9]{32}$/.test(key)) {
    res.status(400).json({ error: 'missing or invalid key' });
    return null;
  }
  const site = await lookupSite(key);
  if (!site) {
    res.status(403).json({ error: 'unknown key' });
    return null;
  }
  if (!originAllowed(req.get('origin'), site.hostname)) {
    res.status(403).json({ error: 'origin not allowed' });
    return null;
  }
  if (!withinRateLimit(`${kind}:${key}`, LIMITS[kind])) {
    res.status(429).json({ error: 'rate limited' });
    return null;
  }
  return site;
}

// ---- input clamping -------------------------------------------------------------------------

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 ? value.slice(0, max) : null;
}

/** Milliseconds: finite, non-negative, under 10 minutes. */
function millis(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 600_000
    ? Math.round(value)
    : null;
}

function layoutShift(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Collapses ids so /products/123 and /products/456 are reported as one page: /products/:id */
function normalizePath(url: unknown): string {
  if (typeof url !== 'string') return '/';
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return '/';
  }
  const segments = pathname.split('/').map((segment) =>
    /^\d+$/.test(segment) || UUID_SEGMENT.test(segment) || /^[0-9a-f]{16,}$/i.test(segment) ? ':id' : segment,
  );
  const normalized = segments.join('/').replace(/\/+$/, '') || '/';
  return normalized.slice(0, 200);
}

/** Drops the query string and hash so tokens or emails in URLs are never stored. */
function stripUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`.slice(0, 500);
  } catch {
    return null;
  }
}

// ---- routes ---------------------------------------------------------------------------------

ingestRouter.post('/rum', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const site = await authorize(req, res, body.k, 'rum');
  if (!site) return;

  const m = {
    ttfb: millis(body.ttfb),
    fcp: millis(body.fcp),
    lcp: millis(body.lcp),
    inp: millis(body.inp),
    load: millis(body.load),
    cls: layoutShift(body.cls),
  };
  if (Object.values(m).every((v) => v === null)) {
    res.status(204).end();
    return;
  }

  await query(
    `INSERT INTO rum_events (site_id, path, device, ttfb_ms, fcp_ms, lcp_ms, inp_ms, load_ms, cls)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [site.id, normalizePath(body.url), body.mobile === true ? 'mobile' : 'desktop', m.ttfb, m.fcp, m.lcp, m.inp, m.load, m.cls],
  );
  res.status(204).end();
});

ingestRouter.post('/error', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const site = await authorize(req, res, body.k, 'error');
  if (!site) return;

  const message = text(body.message, 500);
  if (!message) {
    res.status(400).json({ error: 'message is required' });
    return;
  }
  const stack = text(body.stack, 8000);
  const print = fingerprint(message, stack);

  let isNew = false;
  if (config.alertOnNewErrors) {
    const seen = await queryOne('SELECT 1 FROM error_events WHERE site_id = $1 AND fingerprint = $2 LIMIT 1', [
      site.id,
      print,
    ]);
    isNew = seen === null;
  }

  const pageUrl = stripUrl(body.url);
  await query(
    `INSERT INTO error_events (site_id, fingerprint, message, stack, page_url, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [site.id, print, message, stack, pageUrl, req.get('user-agent')?.slice(0, 300) ?? null],
  );
  res.status(204).end();

  if (isNew) {
    void sendAlert(`🐞 New JS error on ${site.name}`, `${message}${pageUrl ? `\n${pageUrl}` : ''}`);
  }
});
