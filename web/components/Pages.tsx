import { ChevronDown, Plus } from 'lucide-react';
import { createPage, deletePage, updatePage } from '@/app/actions';
import { StatusBadge, type Health } from '@/components/Status';
import { fmtMs, fmtPct, timeAgo } from '@/lib/format';
import type { Page } from '@/lib/types';

function healthOfPage(page: Page, siteEnabled: boolean): Health {
  if (!siteEnabled || !page.enabled) return 'paused';
  return page.status === 'unknown' ? 'unknown' : page.status;
}

/** The path when the page is on the site's own host, the full address otherwise. */
export function pageAddress(url: string, siteUrl: string): string {
  try {
    const u = new URL(url);
    return u.host === new URL(siteUrl).host ? `${u.pathname}${u.search ? '?…' : ''}` : `${u.host}${u.pathname}`;
  } catch {
    return url;
  }
}

function lastResult(p: Page): string {
  if (!p.last_checked_at) return 'Not checked yet. The first check runs within a few seconds.';
  const when = `Last check ${timeAgo(p.last_checked_at)}`;
  if (p.last_error) return `${when}: ${p.last_error}.`;
  return `${when}: answered ${p.last_status_code} in ${fmtMs(p.last_response_ms)}.`;
}

function PageForm({ siteId, page }: { siteId: string; page?: Page }) {
  const key = page?.id ?? 'new';
  const action = page ? updatePage.bind(null, siteId, page.id) : createPage.bind(null, siteId);
  return (
    <form action={action}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`pg-name-${key}`}>Name</label>
          <input id={`pg-name-${key}`} name="name" required maxLength={100} defaultValue={page?.name} placeholder="Blog" />
        </div>
        <div className="field">
          <label htmlFor={`pg-url-${key}`}>Address</label>
          <input id={`pg-url-${key}`} name="url" required defaultValue={page?.url} placeholder="/blog or https://…" />
          <span className="hint">A path on this site, such as /blog, or a full address.</span>
        </div>
        <div className="field">
          <label htmlFor={`pg-keyword-${key}`}>Page must contain</label>
          <input id={`pg-keyword-${key}`} name="keyword" maxLength={300} defaultValue={page?.keyword ?? ''} placeholder="Optional text" />
        </div>
        <div className="field">
          <label htmlFor={`pg-status-${key}`}>Expected status code</label>
          <input id={`pg-status-${key}`} name="expected_status" type="number" min={100} max={599} defaultValue={page?.expected_status ?? ''} placeholder="Any 2xx" />
        </div>
        <div className="field field-wide">
          <label htmlFor={`pg-wait-${key}`}>Wait for element</label>
          <input id={`pg-wait-${key}`} name="wait_for_selector" maxLength={300} defaultValue={page?.wait_for_selector ?? ''} placeholder="#articles li" />
          <span className="hint">A CSS selector that only shows up once the section has loaded its data. Needs a real browser.</span>
        </div>
        <label className="switch">
          <input className="switch-input" name="browser_check" type="checkbox" role="switch" defaultChecked={page?.browser_check ?? false} />
          Check in a real browser
        </label>
        <label className="switch">
          <input className="switch-input" name="fail_on_page_errors" type="checkbox" role="switch" defaultChecked={page?.fail_on_page_errors ?? false} />
          Count JavaScript errors as down
        </label>
        <label className="switch field-wide">
          <input className="switch-input" name="enabled" type="checkbox" role="switch" defaultChecked={page?.enabled ?? true} />
          Check this page
        </label>
      </div>
      <div className="card-foot">
        <button type="submit" className="btn btn-primary">
          {page ? 'Save page' : 'Add page'}
        </button>
      </div>
    </form>
  );
}

export function PagesCard({
  siteId,
  siteUrl,
  siteEnabled,
  pages,
  canEdit,
  period,
}: {
  siteId: string;
  siteUrl: string;
  siteEnabled: boolean;
  pages: Page[];
  canEdit: boolean;
  period: string;
}) {
  const down = pages.filter((p) => p.enabled && p.status === 'down').length;
  return (
    <section className="card" aria-labelledby="pages-title" id="pages">
      <div className="card-head">
        <div>
          <h2 id="pages-title">More pages</h2>
          <p>
            {pages.length === 0
              ? 'None yet'
              : `${pages.length} ${pages.length === 1 ? 'page' : 'pages'}${down ? `, ${down} down` : ''}. Checked on the site's schedule; the site is down while any of them is.`}
          </p>
        </div>
      </div>

      {pages.length === 0 && (
        <p className="empty-inline">
          {canEdit
            ? 'Add the other pages and sections that matter, such as /blog or /pricing, to check them alongside the main address.'
            : 'No other pages are checked for this site.'}
        </p>
      )}

      {pages.length > 0 && (
        <ul className="error-list endpoints-list">
          {pages.map((p) => (
            <li key={p.id}>
              <details className="error-row">
                <summary>
                  <ChevronDown className="chev" aria-hidden="true" />
                  <StatusBadge health={healthOfPage(p, siteEnabled)} />
                  <span className="err-msg">
                    {p.name}{' '}
                    <span className="muted endpoint-url">
                      {pageAddress(p.url, siteUrl)}
                      {p.browser_check ? ' · browser' : ''}
                    </span>
                  </span>
                  <span
                    className={`endpoint-uptime${p.uptime_pct !== null && p.uptime_pct < 99 ? ' endpoint-uptime-low' : ''}`}
                    title={`Uptime over the last ${period}`}
                  >
                    {fmtPct(p.uptime_pct)}
                  </span>
                  <span className="err-seen" title="Average response time">
                    {fmtMs(p.avg_ms)}
                  </span>
                </summary>
                <div className="error-body">
                  <p className={p.last_error ? 'endpoint-error' : 'muted'}>{lastResult(p)}</p>
                </div>
                {canEdit && (
                  <>
                    <PageForm siteId={siteId} page={p} />
                    <form action={deletePage.bind(null, siteId, p.id)} className="endpoint-delete">
                      <button type="submit" className="btn btn-danger btn-sm">
                        Delete {p.name}
                      </button>
                    </form>
                  </>
                )}
              </details>
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <details className="error-row add-endpoint">
          <summary>
            <Plus className="chev" aria-hidden="true" />
            <span className="err-msg">Add a page</span>
          </summary>
          <PageForm siteId={siteId} />
        </details>
      )}
    </section>
  );
}
