import { chromium, errors, type Browser, type BrowserContext } from 'playwright';
import { config } from './config.js';
import type { CheckDetails, CheckResult, FailedRequest, Site } from './types.js';

type BrowserTarget = Pick<Site, 'url' | 'timeout_ms' | 'expected_status' | 'keyword' | 'wait_for_selector' | 'fail_on_page_errors'>;

const MAX_ENTRIES = 20;
const MAX_TEXT = 300;
/** After the page is ready, wait this long at most for late data requests so their failures are seen */
const SETTLE_MS = 3000;

// ---- one shared Chromium, launched on first use ------------------------------------------------

let browserPromise: Promise<Browser> | null = null;

function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    const launching = chromium.launch({ headless: true }).then(
      (browser) => {
        browser.on('disconnected', () => {
          if (browserPromise === launching) browserPromise = null;
        });
        return browser;
      },
      (err: unknown) => {
        browserPromise = null;
        throw err;
      },
    );
    browserPromise = launching;
  }
  return browserPromise;
}

/** Closes the shared browser, if one was started. Called on shutdown. */
export async function closeBrowser(): Promise<void> {
  const launching = browserPromise;
  browserPromise = null;
  const browser = await launching?.catch(() => null);
  await browser?.close().catch(() => undefined);
}

// ---- concurrency limit: each check is a Chromium tab -------------------------------------------

let active = 0;
const waiting: (() => void)[] = [];

async function acquire(): Promise<void> {
  if (active < config.maxBrowserChecks) {
    active += 1;
    return;
  }
  await new Promise<void>((resolve) => waiting.push(resolve));
}

function release(): void {
  const next = waiting.shift();
  if (next) next(); // hand the slot straight over
  else active -= 1;
}

// ---- helpers -----------------------------------------------------------------------------------

function clip(value: string): string {
  return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
}

function pushCapped<T>(list: T[], item: T): void {
  if (list.length < MAX_ENTRIES) list.push(item);
}

/** Drops query strings and fragments so tokens in URLs are never stored. */
function stripUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return clip(`${parsed.origin}${parsed.pathname}`);
  } catch {
    return clip(url);
  }
}

function baseHost(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** The site's own hostname or any subdomain of it, e.g. api.example.com for example.com. */
function isSameSite(url: string, siteHost: string): boolean {
  const host = baseHost(url);
  return host !== '' && (host === siteHost || host.endsWith(`.${siteHost}`));
}

/** Playwright errors span several lines and start with the method name; keep the first line. */
function shortMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return clip(message.split('\n')[0].replace(/^[\w.]+:\s*/, ''));
}

function describeRequest(r: FailedRequest): string {
  return `${r.method} ${r.url} ${r.status !== null ? `answered ${r.status}` : `failed (${r.error})`}`;
}

/** Which "page is broken" signals count as a failure when fail_on_page_errors is on. */
function pageProblem(details: CheckDetails): string | null {
  if (details.page_errors.length > 0) {
    const n = details.page_errors.length;
    return `${n} JavaScript ${n === 1 ? 'error' : 'errors'} on the page: ${details.page_errors[0]}`;
  }
  const own = details.failed_requests.filter((r) => r.same_site);
  if (own.length > 0) {
    return `${own.length} failed ${own.length === 1 ? 'request' : 'requests'} to the site: ${describeRequest(own[0])}`;
  }
  return null;
}

// ---- the check ---------------------------------------------------------------------------------

/**
 * Loads the page in headless Chromium, waits for the selector and keyword (if set) to show up in
 * the rendered page, and records JavaScript errors and failed requests. Never throws.
 * The whole check, including waiting for content, has to finish within the site's timeout.
 */
export async function runBrowserCheck(site: BrowserTarget): Promise<CheckResult> {
  const details: CheckDetails = { page_errors: [], console_errors: [], failed_requests: [] };
  let statusCode: number | null = null;
  let context: BrowserContext | null = null;

  await acquire();
  let started = performance.now();
  const remaining = () => Math.max(1, Math.round(started + site.timeout_ms - performance.now()));
  const elapsed = () => Math.round(performance.now() - started);
  const fail = (error: string): CheckResult => ({ ok: false, statusCode, responseMs: elapsed(), error, details });

  try {
    const browser = await getBrowser();
    started = performance.now(); // launching Chromium the first time shouldn't count against the site

    context = await browser.newContext({ serviceWorkers: 'block' });
    // If the site carries the SiteWatch snippet, don't let the check count as a real visitor
    await context.route(`${config.publicUrl}/ingest/**`, (route) => route.fulfill({ status: 204 }));

    const page = await context.newPage();
    const siteHost = baseHost(site.url);

    page.on('pageerror', (err) => pushCapped(details.page_errors, clip(err.message || String(err))));
    page.on('console', (msg) => {
      if (msg.type() === 'error') pushCapped(details.console_errors, clip(msg.text()));
    });
    page.on('requestfailed', (request) => {
      const error = request.failure()?.errorText ?? 'failed';
      if (error === 'net::ERR_ABORTED') return; // cancelled by the page itself, e.g. navigation away
      pushCapped(details.failed_requests, {
        method: request.method(),
        url: stripUrl(request.url()),
        status: null,
        error,
        same_site: isSameSite(request.url(), siteHost),
      });
    });
    page.on('response', (response) => {
      if (response.status() < 400) return;
      pushCapped(details.failed_requests, {
        method: response.request().method(),
        url: stripUrl(response.url()),
        status: response.status(),
        error: null,
        same_site: isSameSite(response.url(), siteHost),
      });
    });

    try {
      const response = await page.goto(site.url, { waitUntil: 'load', timeout: remaining() });
      statusCode = response?.status() ?? null;
    } catch (err) {
      if (err instanceof errors.TimeoutError) return fail(`Page did not finish loading within ${site.timeout_ms} ms`);
      return fail(shortMessage(err));
    }

    const statusOk =
      statusCode === null ||
      (site.expected_status !== null ? statusCode === site.expected_status : statusCode >= 200 && statusCode < 300);
    if (!statusOk) return fail(`Unexpected HTTP status ${statusCode}`);

    if (site.wait_for_selector) {
      try {
        await page.locator(site.wait_for_selector).first().waitFor({ state: 'visible', timeout: remaining() });
      } catch (err) {
        if (err instanceof errors.TimeoutError) {
          return fail(`"${site.wait_for_selector}" did not appear within ${site.timeout_ms} ms`);
        }
        return fail(`Selector "${site.wait_for_selector}" could not be used: ${shortMessage(err)}`);
      }
    }

    if (site.keyword) {
      try {
        await page.waitForFunction((text) => document.body?.innerText.includes(text) ?? false, site.keyword, {
          timeout: remaining(),
          polling: 250,
        });
      } catch {
        return fail(`Page does not show "${site.keyword}" within ${site.timeout_ms} ms`);
      }
    }

    const readyMs = elapsed();

    // Give data requests that start late a moment to finish, so their failures are recorded
    await page.waitForLoadState('networkidle', { timeout: Math.min(remaining(), SETTLE_MS) }).catch(() => undefined);

    if (site.fail_on_page_errors) {
      const problem = pageProblem(details);
      if (problem) return { ...fail(problem), responseMs: readyMs };
    }

    return { ok: true, statusCode, responseMs: readyMs, error: null, details };
  } catch (err) {
    return fail(`Browser check could not run: ${shortMessage(err)}`);
  } finally {
    await context?.close().catch(() => undefined);
    release();
  }
}
