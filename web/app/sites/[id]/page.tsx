import type { Metadata } from 'next';
import { ArrowLeft, Check, ChevronDown, CircleAlert, ExternalLink, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CopyButton } from '@/components/CopyButton';
import { EndpointsCard } from '@/components/Endpoints';
import { LineChart } from '@/components/LineChart';
import { PhaseBar, TimingBreakdown } from '@/components/TimingBreakdown';
import { CollectionsCard } from '@/components/Collections';
import { pageAddress, PagesCard } from '@/components/Pages';
import { phaseTotal, stalledPhase } from '@/lib/phases';
import { Meter } from '@/components/Meter';
import { Pulse, pulseSummary } from '@/components/Pulse';
import { RangeTabs } from '@/components/RangeTabs';
import { CheckNowButton } from '@/components/CheckNow';
import { SiteNotificationsCard } from '@/components/SiteNotifications';
import { Avatar, HEALTH_ICON, healthOf, StatusBadge, TONE } from '@/components/Status';
import { api, ApiError } from '@/lib/api';
import {
  displayUrl,
  fmtCls,
  fmtDateTime,
  fmtDuration,
  fmtInt,
  fmtMs,
  fmtPct,
  parseRange,
  RANGES,
  rangeLabel,
  timeAgo,
} from '@/lib/format';
import { buildSlots } from '@/lib/slots';
import { describeInterval, formatInterval, INTERVAL_PRESETS } from '@/lib/interval';
import { canEditSites } from '@/lib/roles';
import { requireUser } from '@/lib/session';
import type { ChecksResponse, Incident, Page, SiteDetail } from '@/lib/types';
import { type Metric, RATING_LABEL, rate } from '@/lib/vitals';
import { deleteSite, updateSite } from '../../actions';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ range?: string; tab?: string; saved?: string; error?: string; endpoint?: string; done?: string }>;
};

export async function generateMetadata({ params }: Pick<Props, 'params'>): Promise<Metadata> {
  const { id } = await params;
  try {
    return { title: (await api.getSite(id)).name };
  } catch {
    return { title: 'Site' };
  }
}

function stateDetail(site: SiteDetail, open: Incident | undefined, lastEnded: Incident | undefined): string {
  if (!site.enabled) return 'Checks are paused. Turn them back on in settings.';
  if (open) return `Down since ${fmtDateTime(open.started_at)}${open.reason ? `: ${open.reason}.` : '.'}`;
  if (site.status === 'unknown') return 'The first check runs within a few seconds.';
  if (lastEnded) return `The last outage ended ${timeAgo(lastEnded.resolved_at)}.`;
  return 'No outages recorded.';
}

const VITALS: { key: Metric; name: string; abbr: string; field: 'lcp_p75' | 'inp_p75' | 'cls_p75' | 'ttfb_p75' | 'fcp_p75' }[] = [
  { key: 'lcp', name: 'Main content appears', abbr: 'LCP', field: 'lcp_p75' },
  { key: 'inp', name: 'Responds to clicks', abbr: 'INP', field: 'inp_p75' },
  { key: 'cls', name: 'Layout stays put', abbr: 'CLS', field: 'cls_p75' },
  { key: 'ttfb', name: 'Server answers', abbr: 'TTFB', field: 'ttfb_p75' },
  { key: 'fcp', name: 'First content appears', abbr: 'FCP', field: 'fcp_p75' },
];

function RatedValue({ metric, value }: { metric: Metric; value: number | null }) {
  const rating = rate(metric, value);
  const text = metric === 'cls' ? fmtCls(value) : fmtMs(value);
  return <span className={rating ? `rating-${rating}` : undefined}>{text}</span>;
}

export default async function SitePage({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const range = parseRange(query.range);
  const tab: SiteTab = SITE_TABS.find((t) => t.key === query.tab)?.key ?? 'overview';
  const session = await requireUser();
  const canEdit = canEditSites(session.user.role);
  const isAdmin = session.user.role === 'admin';

  let site: SiteDetail;
  try {
    site = await api.getSite(id);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  const [checks, rum, errors, incidents, { endpoints }, { pages }, { collections }, channels] = await Promise.all([
    api.checks(id, range),
    api.rum(id, range),
    api.errors(id, range),
    api.incidents(id),
    api.endpoints(id, range),
    api.pages(id, range),
    api.collections(id),
    api.siteNotifications(id),
  ]);

  const now = Date.now();
  const rangeMs = RANGES.find((r) => r.key === range)?.ms ?? 24 * 60 * 60_000;
  const from = now - rangeMs;
  const period = rangeLabel(range);

  const slots = buildSlots(
    checks.series.map((s) => ({ t: s.t, total: s.total, ok: s.ok_count })),
    checks.bucket_ms,
    Math.ceil(rangeMs / checks.bucket_ms),
    now,
  );

  const open = incidents.find((i) => i.resolved_at === null);
  const lastEnded = incidents.find((i) => i.resolved_at !== null);
  const noRumYet = rum.summary.samples === 0;
  const lcpThreshold = site.lcp_threshold_ms;

  const health = healthOf(site);
  const HealthIcon = HEALTH_ICON[health];

  return (
    <main>
      <Link href="/" className="back">
        <ArrowLeft aria-hidden="true" />
        All sites
      </Link>

      <header className="site-head">
        <div className="site-id">
          <Avatar name={site.name} large />
          <div>
            <div className="title-row">
              <h1>{site.name}</h1>
              <StatusBadge health={health} />
            </div>
            <a href={site.url} target="_blank" rel="noreferrer" className="site-link">
              {displayUrl(site.url)}
              <ExternalLink aria-hidden="true" />
            </a>
          </div>
        </div>
        <div className="site-head-actions">
          {tab !== 'alerts' && <RangeTabs siteId={site.id} current={range} tab={tab} />}
          {canEdit && site.enabled && <CheckNowButton siteId={site.id} tab={tab} range={range} />}
        </div>
      </header>

      {query.saved && (
        <p className="notice tone-up" role="status">
          <Check aria-hidden="true" />
          Settings saved.
        </p>
      )}
      {query.endpoint && !query.error && (
        <p className="notice tone-up" role="status">
          <Check aria-hidden="true" />
          {query.endpoint === 'added' ? 'Endpoint added. Its first check runs within a few seconds.' : query.endpoint === 'deleted' ? 'Endpoint deleted.' : 'Endpoint saved.'}
        </p>
      )}
      {query.done === 'checked' && !query.error && (
        <p className={`notice ${site.status === 'down' ? 'tone-idle' : 'tone-up'}`} role="status">
          {site.status === 'down' ? <RefreshCw aria-hidden="true" /> : <Check aria-hidden="true" />}
          {site.status === 'down' ? 'Check finished. Something is still failing; the details are below.' : 'Check finished: everything passed.'}
        </p>
      )}
      {query.done && DONE_NOTICES[query.done] && !query.error && (
        <p className="notice tone-up" role="status">
          <Check aria-hidden="true" />
          {DONE_NOTICES[query.done]}
        </p>
      )}
      {query.error && (
        <p className="notice tone-down" role="alert">
          <CircleAlert aria-hidden="true" />
          {query.error}
        </p>
      )}

      <div className="stack">
        <div className={`banner banner-sm ${TONE[health]}`}>
          <span className="banner-icon">
            <HealthIcon aria-hidden="true" />
          </span>
          <div>
            <h2>{stateDetail(site, open, lastEnded)}</h2>
            <p className="muted">
              Last check {timeAgo(site.last_checked_at)}. Checks every{' '}
              {describeInterval(site.browser_check ? Math.max(60, site.check_interval_seconds) : site.check_interval_seconds)}
              {site.browser_check ? ' in a real browser' : ''}.
            </p>
          </div>
        </div>

        <SiteTabs siteId={site.id} range={range} current={tab} />

        {tab === 'alerts' ? (
          <SiteNotificationsCard siteId={site.id} siteName={site.name} channels={channels} isAdmin={isAdmin} />
        ) : tab === 'checks' ? (
          <>
            <PagesCard siteId={site.id} siteUrl={site.url} siteEnabled={site.enabled} pages={pages} canEdit={canEdit} period={period} />
            <CollectionsCard siteId={site.id} siteUrl={site.url} siteEnabled={site.enabled} collections={collections} canEdit={canEdit} />
            <EndpointsCard siteId={site.id} siteEnabled={site.enabled} endpoints={endpoints} canEdit={canEdit} period={period} />
          </>
        ) : tab === 'response' ? (
          <section className="card" aria-labelledby="response">
            <div className="card-head">
              <div>
                <h2 id="response">Response time</h2>
                <p>How long page checks took over the last {period}</p>
              </div>
            </div>
            <div className="card-body">
              {!site.check_page ? (
                <p className="empty-inline">The page itself isn&rsquo;t checked, so there are no response times. Turn it back on in settings.</p>
              ) : checks.summary.total === 0 ? (
                <p className="empty-inline">No checks in the last {period} yet.</p>
              ) : (
                <>
                  <div className="kpis">
                    <Kpi label="Average response" value={fmtMs(checks.summary.avg_ms)} />
                    <Kpi label="Slowest 1 in 20" value={fmtMs(checks.summary.p95_ms)} />
                    <Kpi label="Latest check" value={fmtMs(checks.latest_timed?.response_ms ?? null)} />
                  </div>

                  <div>
                    <h3 className="card-title">Over time</h3>
                    <LineChart
                      id="resp"
                      points={checks.series.map((s) => ({ t: s.t, v: s.avg_ms }))}
                      from={from}
                      to={now}
                      bucketMs={checks.bucket_ms}
                      format={fmtMs}
                      label="Average response time"
                    />
                  </div>

                  <TimingBreakdown average={checks.phases} latest={checks.latest_timed} period={period} />
                </>
              )}
            </div>
            {pages.length > 0 && <PagesResponseTable pages={pages} siteUrl={site.url} period={period} />}
          </section>
        ) : (
        <>
        <section className="card" aria-labelledby="availability">
          <div className="card-head">
            <div>
              <h2 id="availability">Availability</h2>
              <p>Uptime checks over the last {period}</p>
            </div>
          </div>
          <div className="card-body">
            {!site.check_page ? (
              <p className="empty-inline">The page itself isn&rsquo;t checked; only the API endpoints below are. Turn it back on in settings.</p>
            ) : checks.summary.total === 0 ? (
              <p className="empty-inline">No checks in the last {period} yet.</p>
            ) : (
              <>
                <div className="kpis">
                  <Kpi label="Uptime" value={fmtPct(checks.summary.uptime_pct)} />
                  <Kpi label="Checks run" value={fmtInt(checks.summary.total)} />
                </div>

                <div>
                  <Pulse slots={slots} summary={pulseSummary(slots, period)} large />
                  <p className="pulse-caption">Each bar is a slice of the last {period}. Tall red bars are slices where checks failed.</p>
                </div>
              </>
            )}
          </div>
          {site.browser_check && checks.latest_browser_check && (
            <LastBrowserCheck check={checks.latest_browser_check} />
          )}
          {checks.recent_failures.length > 0 && (
            <div className="table-section">
              <h3 className="card-title">Recent failed checks</h3>
              <div className="table-wrap" role="region" aria-label="Recent failed checks" tabIndex={0}>
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">When</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="r">
                        Time
                      </th>
                      <th scope="col">What happened</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checks.recent_failures.map((f) => (
                      <tr key={f.checked_at}>
                        <td>{fmtDateTime(f.checked_at)}</td>
                        <td>{f.status_code ?? 'No answer'}</td>
                        <td className="r">{fmtMs(f.response_ms)}</td>
                        <td>
                          {f.error ?? 'Check failed'}
                          {(() => {
                            const stalled = stalledPhase(f, site.url.startsWith('https:') || f.redirect_ms !== null);
                            return stalled && <span className="phase-hint">Stopped while {stalled}</span>;
                          })()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="speed">
          <div className="card-head">
            <div>
              <h2 id="speed">Page speed</h2>
              <p>
                {noRumYet
                  ? `No page views in the last ${period}`
                  : `${fmtInt(rum.summary.samples)} page ${rum.summary.samples === 1 ? 'view' : 'views'} in the last ${period}, 75th percentile`}
              </p>
            </div>
          </div>
          {noRumYet ? (
            <p className="empty-inline">
              <a href="#setup">Add the snippet</a> to your site to see how fast pages load for real visitors.
            </p>
          ) : (
            <>
              <div className="card-body">
                <p className="prose">Each value is the 75th percentile: three in four visits were this fast or faster.</p>
                <ul className="vitals">
                  {VITALS.map((v) => {
                    const value = rum.summary[v.field];
                    const rating = rate(v.key, value);
                    return (
                      <li key={v.key} className="vital">
                        <div className="vital-top">
                          <span>
                            {v.name} <span className="muted">({v.abbr})</span>
                          </span>
                          {rating && <span className={`badge badge-${rating}`}>{RATING_LABEL[rating]}</span>}
                        </div>
                        <div className="vital-value">{v.key === 'cls' ? fmtCls(value) : fmtMs(value)}</div>
                        <Meter metric={v.key} value={value} />
                      </li>
                    );
                  })}
                </ul>

                <div>
                  <h3 className="card-title">Main content (LCP) over time</h3>
                  <LineChart
                    id="lcp"
                    points={rum.series.map((s) => ({ t: s.t, v: s.lcp_p75 }))}
                    from={from}
                    to={now}
                    bucketMs={rum.bucket_ms}
                    format={fmtMs}
                    label="Main content load time, 75th percentile"
                    threshold={lcpThreshold}
                  />
                </div>

                {rum.devices.length > 1 && (
                  <p className="prose">
                    {rum.devices
                      .map((d) => `${d.device === 'mobile' ? 'Phones' : 'Desktops'}: ${fmtMs(d.lcp_p75)} (${fmtInt(d.samples)} views)`)
                      .join('. ')}
                    .
                  </p>
                )}
              </div>

              <div className="table-section">
                <h3 className="card-title">By page</h3>
                <div className="table-wrap" role="region" aria-label="Page speed by page" tabIndex={0}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Page</th>
                        <th scope="col" className="r">Views</th>
                        <th scope="col" className="r">Main content</th>
                        <th scope="col" className="r">Clicks</th>
                        <th scope="col" className="r">Layout shift</th>
                        <th scope="col" className="r">Server</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rum.pages.map((p) => (
                        <tr key={p.path}>
                          <td className="path">{p.path}</td>
                          <td className="r">{fmtInt(p.samples)}</td>
                          <td className="r"><RatedValue metric="lcp" value={p.lcp_p75} /></td>
                          <td className="r"><RatedValue metric="inp" value={p.inp_p75} /></td>
                          <td className="r"><RatedValue metric="cls" value={p.cls_p75} /></td>
                          <td className="r"><RatedValue metric="ttfb" value={p.ttfb_p75} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>

        <section className="card" aria-labelledby="errors">
          <div className="card-head">
            <div>
              <h2 id="errors">JavaScript errors</h2>
              <p>
                {errors.groups.length === 0
                  ? `Nothing in the last ${period}`
                  : `${fmtInt(errors.total)} ${errors.total === 1 ? 'error' : 'errors'} in ${errors.groups.length} ${errors.groups.length === 1 ? 'group' : 'groups'}. Same message from the same place is grouped.`}
              </p>
            </div>
          </div>
          {errors.groups.length === 0 ? (
            <p className="empty-inline">
              {noRumYet ? (
                <>
                  Errors only appear once the <a href="#setup">snippet</a> is on your site.
                </>
              ) : (
                <>No errors in the last {period}.</>
              )}
            </p>
          ) : (
            <ul className="error-list">
              {errors.groups.map((group) => (
                <li key={group.fingerprint}>
                  <details className="error-row">
                    <summary>
                      <ChevronDown className="chev" aria-hidden="true" />
                      <span className="err-msg">{group.message}</span>
                      <span className="count">{fmtInt(group.count)}&times;</span>
                      <span className="err-seen">{timeAgo(group.last_seen)}</span>
                    </summary>
                    <div className="error-body">
                      <p className="muted">
                        First seen {fmtDateTime(group.first_seen)}, last seen {fmtDateTime(group.last_seen)}
                        {group.page_url ? `, most recently on ${displayUrl(group.page_url)}` : ''}.
                      </p>
                      <pre className="code">{group.stack ?? 'No stack trace was sent.'}</pre>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card" aria-labelledby="incidents">
          <div className="card-head">
            <div>
              <h2 id="incidents">Outages</h2>
              <p>{incidents.length === 0 ? 'No outages recorded' : 'Most recent first'}</p>
            </div>
          </div>
          {incidents.length === 0 ? (
            <p className="empty-inline">Nothing has gone down since this site was added.</p>
          ) : (
            <ul className="outage-list">
              {incidents.map((incident) => {
                const end = incident.resolved_at ? new Date(incident.resolved_at).getTime() : now;
                const duration = fmtDuration(end - new Date(incident.started_at).getTime());
                return (
                  <li key={incident.id}>
                    <span className={`outage-dot ${incident.resolved_at ? 'outage-dot-closed' : 'outage-dot-open'}`} aria-hidden="true" />
                    <div>
                      <strong>{fmtDateTime(incident.started_at)}</strong>
                      {incident.resolved_at ? `, back up after ${duration}` : `, still down after ${duration}`}
                      {incident.reason && <div className="outage-reason">{incident.reason}</div>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card" aria-labelledby="setup-title" id="setup">
          <div className="card-head">
            <div>
              <h2 id="setup-title">Add the snippet</h2>
              <p>Page speed and error tracking for real visitors</p>
            </div>
          </div>
          <div className="card-body">
            <p className="prose">
              Paste this tag into the <code>&lt;head&gt;</code> of every page. It records how fast pages load and
              reports JavaScript errors. It sets no cookies, stores no IP addresses and removes query strings from page
              addresses.
            </p>
            <div className="code-wrap">
              <pre className="code">{site.snippet}</pre>
              <CopyButton text={site.snippet} />
            </div>
            <p className="prose">
              In a Next.js app, load it with <code>next/script</code> and <code>strategy=&quot;afterInteractive&quot;</code>,
              and call <code>window.sitewatch?.captureError(error)</code> from <code>error.tsx</code>, because React
              error boundaries hide errors from the browser.
            </p>
          </div>
        </section>

        {canEdit && (
        <>
        <section className="card" aria-labelledby="settings-title" id="settings">
          <div className="card-head">
            <div>
              <h2 id="settings-title">Settings</h2>
              <p>How this site is checked</p>
            </div>
          </div>
          <form action={updateSite.bind(null, site.id)}>
            <div className="form-grid">
              <Field id="s-name" label="Name">
                <input id="s-name" name="name" required maxLength={100} defaultValue={site.name} />
              </Field>
              <Field id="s-url" label="Address">
                <input id="s-url" name="url" type="url" required defaultValue={site.url} />
              </Field>
              <Field id="s-interval" label="Check every" hint="e.g. 30s, 5m, 6hrs, 48hrs, daily, weekly, monthly">
                <input
                  id="s-interval"
                  name="check_interval"
                  required
                  autoComplete="off"
                  defaultValue={formatInterval(site.check_interval_seconds)}
                  list="intervals"
                />
                <datalist id="intervals">
                  {INTERVAL_PRESETS.map((preset) => (
                    <option key={preset} value={preset} />
                  ))}
                </datalist>
              </Field>
              <Field id="s-timeout" label="Give up after (milliseconds)">
                <input id="s-timeout" name="timeout_ms" type="number" min={1000} max={60000} required defaultValue={site.timeout_ms} />
              </Field>
              <Field id="s-status" label="Expected status code" hint="Leave empty to accept any successful answer after redirects.">
                <input
                  id="s-status"
                  name="expected_status"
                  type="number"
                  min={100}
                  max={599}
                  defaultValue={site.expected_status ?? ''}
                  placeholder="Any 2xx"
                />
              </Field>
              <Field
                id="s-keyword"
                label="Page must contain"
                hint="With a real browser, this is looked for in the page as shown, after JavaScript has run."
              >
                <input id="s-keyword" name="keyword" maxLength={200} defaultValue={site.keyword ?? ''} placeholder="Optional" />
              </Field>
              <label className="switch field-wide">
                <input className="switch-input" name="check_page" type="checkbox" role="switch" defaultChecked={site.check_page} />
                Check the address above (turn off for API-only sites)
              </label>
              <label className="switch field-wide">
                <input
                  className="switch-input"
                  name="browser_check"
                  type="checkbox"
                  role="switch"
                  defaultChecked={site.browser_check}
                />
                Check in a real browser
              </label>
              <Field
                id="s-wait"
                label="Wait for element"
                hint="A CSS selector that only shows up once the page has loaded its data, e.g. #products li. Needs a real browser. Browser checks run at most once a minute and must finish within the time above, so allow 20 to 30 seconds."
                wide
              >
                <input
                  id="s-wait"
                  name="wait_for_selector"
                  maxLength={300}
                  defaultValue={site.wait_for_selector ?? ''}
                  placeholder="Optional"
                />
              </Field>
              <label className="switch field-wide">
                <input
                  className="switch-input"
                  name="fail_on_page_errors"
                  type="checkbox"
                  role="switch"
                  defaultChecked={site.fail_on_page_errors}
                />
                Count JavaScript errors and failed requests to this site as down
              </label>
              <Field
                id="s-lcp"
                label="Alert when main content is slower than (milliseconds)"
                hint="Applies when three in four visits over 15 minutes are slower than this, with at least 20 page views."
                wide
              >
                <input id="s-lcp" name="lcp_threshold_ms" type="number" min={500} max={30000} required defaultValue={site.lcp_threshold_ms} />
              </Field>
              <label className="switch field-wide">
                <input className="switch-input" name="enabled" type="checkbox" role="switch" defaultChecked={site.enabled} />
                Run checks (page and API endpoints)
              </label>
            </div>
            <div className="card-foot">
              <button type="submit" className="btn btn-primary">
                Save settings
              </button>
            </div>
          </form>
        </section>

        <details className="card card-danger danger-zone">
          <summary>
            Delete this site
            <ChevronDown className="chev" aria-hidden="true" />
          </summary>
          <div className="card-body">
            <p className="prose">This removes the site along with its checks, page speed data and errors. It can&rsquo;t be undone.</p>
            <form action={deleteSite.bind(null, site.id)}>
              <button type="submit" className="btn btn-danger">
                Delete {site.name}
              </button>
            </form>
          </div>
        </details>
        </>
        )}
        </>
        )}
      </div>
    </main>
  );
}

function LastBrowserCheck({ check }: { check: NonNullable<ChecksResponse['latest_browser_check']> }) {
  const { page_errors, failed_requests, console_errors } = check.details;
  const clean = page_errors.length === 0 && failed_requests.length === 0 && console_errors.length === 0;
  return (
    <div className="table-section">
      <h3 className="card-title">Last browser check</h3>
      <div className="card-body">
        <p className="prose">
          {fmtDateTime(check.checked_at)}: {check.ok ? `page ready in ${fmtMs(check.response_ms)}` : check.error}.{' '}
          {clean ? 'No errors or failed requests on the page.' : 'The page showed these problems:'}
        </p>
        {failed_requests.length > 0 && (
          <div className="table-wrap" role="region" aria-label="Failed requests" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Failed request</th>
                  <th scope="col">Result</th>
                  <th scope="col">Domain</th>
                </tr>
              </thead>
              <tbody>
                {failed_requests.map((r, i) => (
                  <tr key={i}>
                    <td className="path">
                      {r.method} {r.url}
                    </td>
                    <td>{r.status ?? r.error}</td>
                    <td>{r.same_site ? 'This site' : 'Other'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {page_errors.length > 0 && (
          <div>
            <h4 className="label">JavaScript errors</h4>
            <pre className="code">{page_errors.join('\n')}</pre>
          </div>
        )}
        {console_errors.length > 0 && (
          <div>
            <h4 className="label">Console errors</h4>
            <pre className="code">{console_errors.join('\n')}</pre>
          </div>
        )}
      </div>
    </div>
  );
}

const DONE_NOTICES: Record<string, string> = {
  'page-added': 'Page added. Its first check runs within a few seconds.',
  'page-saved': 'Page saved.',
  'page-deleted': 'Page deleted.',
  'collection-added': 'Collection added. Its source is read within a few seconds.',
  'collection-saved': 'Collection saved. Its source is read again within a few seconds.',
  'collection-deleted': 'Collection deleted.',
  'channel-added': 'Channel added. A test message was sent to Discord.',
  'channel-on': 'Channel added. It will be told when this site goes down.',
  'channel-off': 'Channel removed. It will no longer hear about this site.',
};

function PagesResponseTable({ pages, siteUrl, period }: { pages: Page[]; siteUrl: string; period: string }) {
  return (
    <div className="table-section">
      <h3 className="card-title">More pages</h3>
      <div className="table-wrap" role="region" aria-label="Response time of more pages" tabIndex={0}>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Page</th>
              <th scope="col" className="r">
                Average
              </th>
              <th scope="col" className="r">
                Slowest 1 in 20
              </th>
              <th scope="col" className="phase-col">
                Where the time goes (average)
              </th>
            </tr>
          </thead>
          <tbody>
            {pages.map((p) => {
              const total = phaseTotal(p);
              return (
                <tr key={p.id}>
                  <td>
                    {p.name}
                    <span className="phase-hint">{pageAddress(p.url, siteUrl)}</span>
                  </td>
                  <td className="r">{fmtMs(p.avg_ms)}</td>
                  <td className="r">{fmtMs(p.p95_ms)}</td>
                  <td className="phase-col">
                    {total > 0 ? <PhaseBar label={`${p.name}, last ${period}`} total={total} timings={p} compact /> : <span className="muted">No passing checks yet</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type SiteTab = 'overview' | 'checks' | 'response' | 'alerts';

const SITE_TABS: { key: SiteTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'checks', label: 'Pages and APIs' },
  { key: 'response', label: 'Response time' },
  { key: 'alerts', label: 'Notifications' },
];

function SiteTabs({ siteId, range, current }: { siteId: string; range: string; current: SiteTab }) {
  return (
    <nav className="tabs" aria-label="Site sections">
      {SITE_TABS.map((t) => (
        <Link
          key={t.key}
          href={`/sites/${siteId}?range=${range}${t.key === 'overview' ? '' : `&tab=${t.key}`}`}
          aria-current={t.key === current ? 'page' : undefined}
          scroll={false}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="card kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  wide = false,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={wide ? 'field field-wide' : 'field'}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
