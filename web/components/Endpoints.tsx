import { ChevronDown, Plus } from 'lucide-react';
import { createEndpoint, deleteEndpoint, updateEndpoint } from '@/app/actions';
import { StatusBadge, type Health } from '@/components/Status';
import { fmtMs, fmtPct, timeAgo } from '@/lib/format';
import { HTTP_METHODS, type Endpoint } from '@/lib/types';

function healthOfEndpoint(endpoint: Endpoint, siteEnabled: boolean): Health {
  if (!siteEnabled || !endpoint.enabled) return 'paused';
  return endpoint.status === 'unknown' ? 'unknown' : endpoint.status;
}

/** Shows the address without its query string, which may hold an API key. */
function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}${u.search ? '?…' : ''}`;
  } catch {
    return url;
  }
}

function lastResult(e: Endpoint): string {
  if (!e.last_checked_at) return 'Not checked yet. The first check runs within a few seconds.';
  const when = `Last check ${timeAgo(e.last_checked_at)}`;
  if (e.last_error) return `${when}: ${e.last_error}.`;
  return `${when}: answered ${e.last_status_code} in ${fmtMs(e.last_response_ms)}.`;
}

function EndpointForm({ siteId, endpoint }: { siteId: string; endpoint?: Endpoint }) {
  const key = endpoint?.id ?? 'new';
  const action = endpoint ? updateEndpoint.bind(null, siteId, endpoint.id) : createEndpoint.bind(null, siteId);
  const headerText = endpoint ? Object.entries(endpoint.headers).map(([n, v]) => `${n}: ${v}`).join('\n') : '';
  return (
    <form action={action}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`ep-name-${key}`}>Name</label>
          <input id={`ep-name-${key}`} name="name" required maxLength={100} defaultValue={endpoint?.name} placeholder="Product list" />
        </div>
        <div className="field">
          <label htmlFor={`ep-url-${key}`}>Address</label>
          <div className="method-url">
            <select name="method" aria-label="Method" defaultValue={endpoint?.method ?? 'GET'}>
              {HTTP_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <input id={`ep-url-${key}`} name="url" type="url" required defaultValue={endpoint?.url} placeholder="https://api.example.com/products" />
          </div>
        </div>
        <div className="field">
          <label htmlFor={`ep-status-${key}`}>Expected status code</label>
          <input id={`ep-status-${key}`} name="expected_status" type="number" min={100} max={599} defaultValue={endpoint?.expected_status ?? ''} placeholder="Any 2xx" />
        </div>
        <div className="field">
          <label htmlFor={`ep-max-${key}`}>Fail if slower than (milliseconds)</label>
          <input id={`ep-max-${key}`} name="max_response_ms" type="number" min={50} max={60000} defaultValue={endpoint?.max_response_ms ?? ''} placeholder="No limit" />
        </div>
        <div className="field field-wide">
          <label htmlFor={`ep-checks-${key}`}>JSON checks</label>
          <textarea
            id={`ep-checks-${key}`}
            name="assertions"
            rows={3}
            defaultValue={endpoint?.assertions.join('\n')}
            placeholder={'items.length > 0\nstatus == "ok"\ndata.user.id exists'}
          />
          <span className="hint">
            One per line, all must pass. Paths start at the top of the response: <code>items[0].id</code>,{' '}
            <code>items.length</code>. Compare with == != &gt; &gt;= &lt; &lt;= or contains, or end with exists / not
            exists. Text goes in &quot;double quotes&quot;.
          </span>
        </div>
        <div className="field">
          <label htmlFor={`ep-headers-${key}`}>Headers</label>
          <textarea id={`ep-headers-${key}`} name="headers" rows={3} defaultValue={headerText} placeholder="Authorization: Bearer …" spellCheck={false} />
          <span className="hint">One per line. Saved values are hidden; leave •••••• to keep one.</span>
        </div>
        <div className="field">
          <label htmlFor={`ep-body-${key}`}>Request body</label>
          <textarea id={`ep-body-${key}`} name="body" rows={3} defaultValue={endpoint?.body ?? ''} placeholder='{"query": "test"}' spellCheck={false} />
          <span className="hint">For POST, PUT and PATCH. Sent as JSON unless you set a Content-Type header.</span>
        </div>
        <label className="switch field-wide">
          <input className="switch-input" name="enabled" type="checkbox" role="switch" defaultChecked={endpoint?.enabled ?? true} />
          Check this endpoint
        </label>
      </div>
      <div className="card-foot">
        <button type="submit" className="btn btn-primary">
          {endpoint ? 'Save endpoint' : 'Add endpoint'}
        </button>
      </div>
    </form>
  );
}

export function EndpointsCard({
  siteId,
  siteEnabled,
  endpoints,
  canEdit,
  period,
}: {
  siteId: string;
  siteEnabled: boolean;
  endpoints: Endpoint[];
  canEdit: boolean;
  period: string;
}) {
  const down = endpoints.filter((e) => e.enabled && e.status === 'down').length;
  return (
    <section className="card" aria-labelledby="endpoints-title" id="endpoints">
      <div className="card-head">
        <div>
          <h2 id="endpoints-title">API endpoints</h2>
          <p>
            {endpoints.length === 0
              ? 'None yet'
              : `${endpoints.length} ${endpoints.length === 1 ? 'endpoint' : 'endpoints'}${down ? `, ${down} down` : ''}. Checked on the site's schedule; the site is down while any of them is.`}
          </p>
        </div>
      </div>

      {endpoints.length === 0 && (
        <p className="empty-inline">
          {canEdit
            ? 'Add the API calls your site depends on to check their status, speed and JSON.'
            : 'No API endpoints are checked for this site.'}
        </p>
      )}

      {endpoints.length > 0 && (
        <ul className="error-list endpoints-list">
          {endpoints.map((e) => (
            <li key={e.id}>
              <details className="error-row">
                <summary>
                  <ChevronDown className="chev" aria-hidden="true" />
                  <StatusBadge health={healthOfEndpoint(e, siteEnabled)} />
                  <span className="err-msg">
                    {e.name} <span className="muted endpoint-url">{e.method} {shortUrl(e.url)}</span>
                  </span>
                  <span
                    className={`endpoint-uptime${e.uptime_pct !== null && e.uptime_pct < 99 ? ' endpoint-uptime-low' : ''}`}
                    title={`Uptime over the last ${period}`}
                  >
                    {fmtPct(e.uptime_pct)}
                  </span>
                  <span className="err-seen" title="Average response time">
                    {fmtMs(e.avg_ms)}
                  </span>
                </summary>
                <div className="error-body">
                  <p className={e.last_error ? 'endpoint-error' : 'muted'}>{lastResult(e)}</p>
                  {!canEdit && e.assertions.length > 0 && <pre className="code">{e.assertions.join('\n')}</pre>}
                </div>
                {canEdit && (
                  <>
                    <EndpointForm siteId={siteId} endpoint={e} />
                    <form action={deleteEndpoint.bind(null, siteId, e.id)} className="endpoint-delete">
                      <button type="submit" className="btn btn-danger btn-sm">
                        Delete {e.name}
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
            <span className="err-msg">Add an endpoint</span>
          </summary>
          <EndpointForm siteId={siteId} />
        </details>
      )}
    </section>
  );
}
