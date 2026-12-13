import { Activity, CircleAlert, Gauge, Bug, Radar } from 'lucide-react';
import Link from 'next/link';
import { AddSite } from '@/components/AddSite';
import { Pulse, pulseSummary } from '@/components/Pulse';
import { Avatar, HEALTH_ICON, healthOf, StatusBadge, TONE, type Health } from '@/components/Status';
import { api } from '@/lib/api';
import { displayUrl, fmtInt, fmtMs, fmtPct } from '@/lib/format';
import { buildSlots } from '@/lib/slots';
import type { SiteSummary } from '@/lib/types';
import { canEditSites } from '@/lib/roles';
import { requireUser } from '@/lib/session';
import { rate } from '@/lib/vitals';

export const dynamic = 'force-dynamic';

const HALF_HOUR = 30 * 60_000;

/** One plain sentence that answers "is everything OK?" */
function overview(sites: SiteSummary[]): { health: Health; title: string } {
  const active = sites.filter((s) => s.enabled);
  if (active.length === 0) return { health: 'paused', title: 'All checks are paused' };

  const single = active.length === 1;
  const down = active.filter((s) => s.status === 'down').length;
  const slow = active.filter((s) => s.status !== 'down' && s.perf_state === 'slow').length;

  if (down > 0) {
    return { health: 'down', title: single ? 'Your site is down' : `${down} of ${active.length} sites ${down === 1 ? 'is' : 'are'} down` };
  }
  if (active.every((s) => s.status === 'unknown')) return { health: 'unknown', title: 'Running the first checks…' };
  if (slow > 0) {
    return {
      health: 'slow',
      title: single ? 'Your site is up, but loading slowly' : `All sites are up, but ${slow} ${slow === 1 ? 'is' : 'are'} loading slowly`,
    };
  }
  return { health: 'up', title: single ? 'Your site is up' : `All ${active.length} sites are up` };
}

function mean(values: (number | null)[]): number | null {
  const v = values.filter((n): n is number => n !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

function SiteRow({ site }: { site: SiteSummary }) {
  const slots = buildSlots(site.pulse ?? [], HALF_HOUR, 48);
  const lcpRating = rate('lcp', site.lcp_p75_ms);

  return (
    <li>
      <Link href={`/sites/${site.id}`} className="row">
        <span className="site-cell">
          <Avatar name={site.name} />
          <span className="site-text">
            <span className="site-name">{site.name}</span>
            <span className="site-url">{displayUrl(site.url)}</span>
          </span>
        </span>
        <span className="cell-status">
          <StatusBadge health={healthOf(site)} />
        </span>
        <span className="cell-pulse">
          <Pulse slots={slots} summary={pulseSummary(slots, '24 hours')} />
        </span>
        <span className="metric" data-label="Uptime">
          {fmtPct(site.uptime_pct)}
        </span>
        <span className="metric" data-label="Response">
          {fmtMs(site.avg_response_ms)}
        </span>
        <span className={`metric ${lcpRating ? `rating-${lcpRating}` : ''}`} data-label="Content">
          {fmtMs(site.lcp_p75_ms)}
        </span>
        <span className={`metric${site.errors_24h > 0 ? ' has-errors' : ''}`} data-label="Errors">
          {fmtInt(site.errors_24h)}
        </span>
      </Link>
    </li>
  );
}

export default async function HomePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const session = await requireUser();
  const canEdit = canEditSites(session.user.role);
  const sites = await api.listSites();
  const errorTotal = sites.reduce((sum, s) => sum + s.errors_24h, 0);
  const sitesWithErrors = sites.filter((s) => s.errors_24h > 0).length;
  const { health, title } = overview(sites);
  const Icon = HEALTH_ICON[health];
  const uptime = mean(sites.filter((s) => s.enabled).map((s) => s.uptime_pct));
  const response = mean(sites.filter((s) => s.enabled).map((s) => s.avg_response_ms));
  const slowCount = sites.filter((s) => s.enabled && s.status !== 'down' && s.perf_state === 'slow').length;

  if (sites.length === 0) {
    return (
      <main>
        {error && <Notice message={error} />}
        <div className="card empty">
          <span className="empty-icon">
            <Radar aria-hidden="true" />
          </span>
          <h2>Add your first site</h2>
          <p>
            SiteWatch checks that it is up, measures how fast pages load for real visitors, and collects JavaScript
            errors. {canEdit ? 'Add an address to get started.' : 'Ask an admin or dev to add one.'}
          </p>
          {canEdit && <AddSite label="Add a site" />}
        </div>
      </main>
    );
  }

  return (
    <main className="stack">
      {error && <Notice message={error} />}

      <div className="page-head">
        <div>
          <h1>Sites</h1>
          <p className="sub">Everything we watch, over the last 24 hours.</p>
        </div>
        {canEdit && <AddSite />}
      </div>

      <section className={`banner ${TONE[health]}`} aria-label="Overall status">
        <span className="banner-icon">
          <Icon aria-hidden="true" />
        </span>
        <div>
          <h2>{title}</h2>
          <p>
            {errorTotal > 0
              ? `${fmtInt(errorTotal)} JavaScript ${errorTotal === 1 ? 'error' : 'errors'} reported in the last 24 hours.`
              : 'No JavaScript errors reported in the last 24 hours.'}
          </p>
        </div>
      </section>

      <section className="kpis" aria-label="Summary">
        <div className="card kpi">
          <div className="kpi-label">
            Uptime <Activity aria-hidden="true" />
          </div>
          <div className="kpi-value">{fmtPct(uptime)}</div>
          <div className="kpi-detail">Average across active sites</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">
            Response time <Gauge aria-hidden="true" />
          </div>
          <div className="kpi-value">{fmtMs(response)}</div>
          <div className="kpi-detail">{slowCount > 0 ? `${slowCount} ${slowCount === 1 ? 'site is' : 'sites are'} loading slowly` : 'Average uptime check'}</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">
            Errors <Bug aria-hidden="true" />
          </div>
          <div className={`kpi-value${errorTotal > 0 ? ' has-errors' : ''}`}>{fmtInt(errorTotal)}</div>
          <div className="kpi-detail">{sitesWithErrors > 0 ? `On ${sitesWithErrors} ${sitesWithErrors === 1 ? 'site' : 'sites'}` : 'Nothing reported'}</div>
        </div>
      </section>

      <section className="card" aria-label="Sites">
        <div className="row table-head" aria-hidden="true">
          <span>Site</span>
          <span>Status</span>
          <span>Last 24 hours</span>
          <span>Uptime</span>
          <span>Response</span>
          <span>Content</span>
          <span>Errors</span>
        </div>
        <ul className="rows">
          {sites.map((site) => (
            <SiteRow key={site.id} site={site} />
          ))}
        </ul>
      </section>
      <p className="muted">
        Response is the average time to answer an uptime check. Content is how long the main content takes to appear for
        three in four real visits, colored by Google&rsquo;s thresholds (good up to 2.5 s, poor over 4 s). Refreshes
        every 30 seconds.
      </p>
    </main>
  );
}

function Notice({ message }: { message: string }) {
  return (
    <p className="notice tone-down" role="alert">
      <CircleAlert aria-hidden="true" />
      {message}
    </p>
  );
}
