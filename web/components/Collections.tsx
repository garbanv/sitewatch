import { ChevronDown, Plus } from 'lucide-react';
import { createCollection, deleteCollection, updateCollection } from '@/app/actions';
import { pageAddress } from '@/components/Pages';
import { StatusBadge, type Health } from '@/components/Status';
import { fmtDateTime, fmtMs, timeAgo } from '@/lib/format';
import { describeInterval, formatInterval } from '@/lib/interval';
import type { Collection } from '@/lib/types';

function healthOfCollection(c: Collection, siteEnabled: boolean): Health {
  if (!siteEnabled || !c.enabled) return 'paused';
  return c.status === 'unknown' ? 'unknown' : c.status;
}

function summaryLine(c: Collection): string {
  if (!c.last_checked_at) return 'Not read yet. The first check runs within a few seconds.';
  const parts = [`${c.item_count} ${c.item_count === 1 ? 'page' : 'pages'}`, `${c.checked_count} checked so far`];
  if (c.failing_count > 0) parts.push(`${c.failing_count} failing`);
  return `${parts.join(', ')}. Source read ${timeAgo(c.last_checked_at)}, every ${describeInterval(c.check_interval_seconds)}.`;
}

function CollectionForm({ siteId, siteUrl, collection }: { siteId: string; siteUrl: string; collection?: Collection }) {
  const key = collection?.id ?? 'new';
  const action = collection ? updateCollection.bind(null, siteId, collection.id) : createCollection.bind(null, siteId);
  let defaultSource = '/sitemap.xml';
  try {
    defaultSource = new URL('/sitemap.xml', siteUrl).toString();
  } catch {}
  return (
    <form action={action}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`col-name-${key}`}>Name</label>
          <input id={`col-name-${key}`} name="name" required maxLength={100} defaultValue={collection?.name} placeholder="Blog posts" />
        </div>
        <div className="field">
          <label htmlFor={`col-source-${key}`}>Sitemap or feed</label>
          <input id={`col-source-${key}`} name="source_url" required defaultValue={collection?.source_url ?? defaultSource} />
          <span className="hint">A sitemap, a sitemap index, or an RSS / Atom feed. A path such as /sitemap.xml works too.</span>
        </div>
        <div className="field">
          <label htmlFor={`col-paths-${key}`}>Only pages under</label>
          <textarea
            id={`col-paths-${key}`}
            name="path_prefixes"
            rows={2}
            defaultValue={collection?.path_prefixes.join('\n')}
            placeholder={'/blog\n/industry'}
            spellCheck={false}
          />
          <span className="hint">One path per line. /blog means the pages under /blog/, not /blog itself. Leave empty for every page in the source.</span>
        </div>
        <div className="field">
          <label htmlFor={`col-keyword-${key}`}>Every page must contain</label>
          <input id={`col-keyword-${key}`} name="keyword" maxLength={300} defaultValue={collection?.keyword ?? ''} placeholder="Optional text, e.g. from the article footer" />
        </div>
        <div className="field">
          <label htmlFor={`col-interval-${key}`}>Read the source every</label>
          <input
            id={`col-interval-${key}`}
            name="check_interval"
            defaultValue={collection ? formatInterval(collection.check_interval_seconds) : 'hourly'}
            placeholder="hourly"
          />
          <span className="hint">At most as often as the site itself is checked. Failing pages are retried on every check of the site.</span>
        </div>
        <div className="field">
          <label htmlFor={`col-batch-${key}`}>Other pages per run</label>
          <input id={`col-batch-${key}`} name="batch_size" type="number" min={1} max={50} defaultValue={collection?.batch_size ?? 10} />
          <span className="hint">Besides new, newest and failing pages. The rest take turns, so every page is checked over time.</span>
        </div>
        <label className="switch field-wide">
          <input className="switch-input" name="enabled" type="checkbox" role="switch" defaultChecked={collection?.enabled ?? true} />
          Check this collection
        </label>
      </div>
      <div className="card-foot">
        <button type="submit" className="btn btn-primary">
          {collection ? 'Save collection' : 'Add collection'}
        </button>
      </div>
    </form>
  );
}

export function CollectionsCard({
  siteId,
  siteUrl,
  siteEnabled,
  collections,
  canEdit,
}: {
  siteId: string;
  siteUrl: string;
  siteEnabled: boolean;
  collections: Collection[];
  canEdit: boolean;
}) {
  const down = collections.filter((c) => c.enabled && c.status === 'down').length;
  return (
    <section className="card" aria-labelledby="collections-title" id="collections">
      <div className="card-head">
        <div>
          <h2 id="collections-title">Collections</h2>
          <p>
            {collections.length === 0
              ? 'Pages found in a sitemap or feed, such as blog posts'
              : `${collections.length} ${collections.length === 1 ? 'collection' : 'collections'}${down ? `, ${down} down` : ''}. The site is down while a page in one keeps failing or its source can't be read.`}
          </p>
        </div>
      </div>

      {collections.length === 0 && (
        <p className="empty-inline">
          {canEdit
            ? 'Add a collection to check your articles, posts or products as they are published. SiteWatch reads the list from your sitemap or feed, so new pages are picked up on their own.'
            : 'No collections are checked for this site.'}
        </p>
      )}

      {collections.length > 0 && (
        <ul className="error-list endpoints-list">
          {collections.map((c) => (
            <li key={c.id}>
              <details className="error-row">
                <summary>
                  <ChevronDown className="chev" aria-hidden="true" />
                  <StatusBadge health={healthOfCollection(c, siteEnabled)} />
                  <span className="err-msg">
                    {c.name}{' '}
                    <span className="muted endpoint-url">
                      {c.path_prefixes.length > 0 ? c.path_prefixes.join(', ') : pageAddress(c.source_url, siteUrl)}
                    </span>
                  </span>
                  <span className={`endpoint-uptime${c.failing_count > 0 ? ' endpoint-uptime-low' : ''}`} title="Pages failing">
                    {c.failing_count > 0 ? `${c.failing_count} failing` : `${c.item_count} pages`}
                  </span>
                </summary>
                <div className="error-body">
                  <p className="muted">{summaryLine(c)}</p>
                  {c.last_error && <p className="endpoint-error">{c.last_error}</p>}

                  {c.failing.length > 0 && (
                    <div className="table-wrap" role="region" aria-label={`Failing pages in ${c.name}`} tabIndex={0}>
                      <table className="table">
                        <thead>
                          <tr>
                            <th scope="col">Failing page</th>
                            <th scope="col">What happened</th>
                            <th scope="col">Since</th>
                          </tr>
                        </thead>
                        <tbody>
                          {c.failing.map((f) => (
                            <tr key={f.url}>
                              <td className="path">
                                <a href={f.url} target="_blank" rel="noreferrer">
                                  {pageAddress(f.url, siteUrl)}
                                </a>
                              </td>
                              <td>{f.error ?? `HTTP ${f.status_code}`}</td>
                              <td>{f.failing_since ? fmtDateTime(f.failing_since) : '–'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {c.newest.length > 0 && (
                    <div className="table-wrap" role="region" aria-label={`Newest pages in ${c.name}`} tabIndex={0}>
                      <table className="table">
                        <thead>
                          <tr>
                            <th scope="col">Newest pages</th>
                            <th scope="col">Published</th>
                            <th scope="col">Last result</th>
                          </tr>
                        </thead>
                        <tbody>
                          {c.newest.map((n) => (
                            <tr key={n.url}>
                              <td className="path">
                                <a href={n.url} target="_blank" rel="noreferrer">
                                  {pageAddress(n.url, siteUrl)}
                                </a>
                              </td>
                              <td>{n.published_at ? fmtDateTime(n.published_at) : '–'}</td>
                              <td className={n.ok === false ? 'endpoint-error' : undefined}>
                                {n.ok === null ? 'Not checked yet' : n.ok ? `OK in ${fmtMs(n.response_ms)}` : (n.error ?? `HTTP ${n.status_code}`)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
                {canEdit && (
                  <>
                    <CollectionForm siteId={siteId} siteUrl={siteUrl} collection={c} />
                    <form action={deleteCollection.bind(null, siteId, c.id)} className="endpoint-delete">
                      <button type="submit" className="btn btn-danger btn-sm">
                        Delete {c.name}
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
            <span className="err-msg">Add a collection</span>
          </summary>
          <CollectionForm siteId={siteId} siteUrl={siteUrl} />
        </details>
      )}
    </section>
  );
}
