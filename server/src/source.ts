/**
 * Reads the addresses listed in a sitemap, a sitemap index, or an RSS / Atom feed. Plain text
 * scanning rather than a full XML parser: these formats are simple and flat, and this keeps the
 * server free of an XML dependency.
 */

export interface SourceEntry {
  url: string;
  /** lastmod in a sitemap, published / updated / pubDate in a feed */
  publishedAt: Date | null;
}

const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
/** A sitemap index may point at many sitemaps; read at most this many of them. */
const MAX_CHILD_SITEMAPS = 25;
const MAX_ENTRIES = 5000;

export async function readSource(url: string, timeoutMs: number): Promise<SourceEntry[]> {
  const text = await fetchText(url, timeoutMs);

  if (/<sitemapindex[\s>]/i.test(text)) {
    const children = blocks(text, 'sitemap')
      .map((b) => tagText(b, 'loc'))
      .filter((u): u is string => u !== null)
      .slice(0, MAX_CHILD_SITEMAPS);
    const entries: SourceEntry[] = [];
    for (const child of children) {
      entries.push(...parseUrlset(await fetchText(new URL(child, url).toString(), timeoutMs)));
      if (entries.length >= MAX_ENTRIES) break;
    }
    return entries.slice(0, MAX_ENTRIES);
  }
  if (/<urlset[\s>]/i.test(text)) return parseUrlset(text).slice(0, MAX_ENTRIES);
  if (/<rss[\s>]|<rdf:RDF[\s>]/i.test(text)) return parseRss(text, url).slice(0, MAX_ENTRIES);
  if (/<feed[\s>]/i.test(text)) return parseAtom(text, url).slice(0, MAX_ENTRIES);
  throw new Error('Not a sitemap or an RSS / Atom feed');
}

async function fetchText(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': 'SiteWatch/1.0 (content check)',
        accept: 'application/xml, text/xml, application/rss+xml, application/atom+xml, */*;q=0.5',
      },
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`${shortUrl(url)} answered HTTP ${res.status}`);
    }
    const length = Number(res.headers.get('content-length') ?? 0);
    if (length > MAX_SOURCE_BYTES) {
      await res.body?.cancel();
      throw new Error(`${shortUrl(url)} is larger than ${MAX_SOURCE_BYTES / 1024 / 1024} MB`);
    }
    const text = await res.text();
    if (text.length > MAX_SOURCE_BYTES) throw new Error(`${shortUrl(url)} is larger than ${MAX_SOURCE_BYTES / 1024 / 1024} MB`);
    return text;
  } catch (err) {
    if (controller.signal.aborted) throw new Error(`${shortUrl(url)} did not answer within ${timeoutMs} ms`);
    const cause = (err as Error & { cause?: NodeJS.ErrnoException }).cause;
    if (cause?.code) throw new Error(`${shortUrl(url)}: ${cause.code}`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function parseUrlset(text: string): SourceEntry[] {
  return blocks(text, 'url')
    .map((b) => ({ url: tagText(b, 'loc'), publishedAt: toDate(tagText(b, 'lastmod')) }))
    .filter((e): e is SourceEntry => e.url !== null);
}

function parseRss(text: string, base: string): SourceEntry[] {
  return blocks(text, 'item')
    .map((b) => {
      const link = tagText(b, 'link') ?? tagText(b, 'guid');
      return {
        url: link ? absolute(link, base) : null,
        publishedAt: toDate(tagText(b, 'pubDate') ?? tagText(b, 'dc:date') ?? tagText(b, 'published')),
      };
    })
    .filter((e): e is SourceEntry => e.url !== null);
}

function parseAtom(text: string, base: string): SourceEntry[] {
  return blocks(text, 'entry')
    .map((b) => {
      // The entry's own page: rel="alternate", or a link with no rel at all
      const links = [...b.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]);
      const pick =
        links.find((a) => /rel\s*=\s*["']alternate["']/i.test(a)) ?? links.find((a) => !/rel\s*=/i.test(a)) ?? links[0];
      const href = pick?.match(/href\s*=\s*["']([^"']+)["']/i)?.[1];
      return {
        url: href ? absolute(decode(href), base) : null,
        publishedAt: toDate(tagText(b, 'published') ?? tagText(b, 'updated')),
      };
    })
    .filter((e): e is SourceEntry => e.url !== null);
}

/** The inner text of each <tag>…</tag> in order; namespaced tags (image:image) don't match. */
function blocks(text: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi');
  return [...text.matchAll(re)].map((m) => m[1]);
}

function tagText(block: string, tag: string): string | null {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
  if (!m) return null;
  const value = decode(m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')).trim();
  return value || null;
}

function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function absolute(link: string, base: string): string | null {
  try {
    const u = new URL(link, base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function toDate(value: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return url;
  }
}

/** Whether the address falls under one of the paths. "/blog" means pages under /blog/, not /blog itself. */
export function underPaths(url: string, prefixes: string[]): boolean {
  if (prefixes.length === 0) return true;
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return false;
  }
  return prefixes.some((p) => {
    const dir = p.endsWith('/') ? p : `${p}/`;
    return path.startsWith(dir) && path.length > dir.length;
  });
}
