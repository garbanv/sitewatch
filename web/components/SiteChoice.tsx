import type { SiteSummary } from '@/lib/types';

/**
 * "Which sites": all of them, or only the ticked ones. Works without JavaScript; with CSS :has()
 * the site list shows only while "Only these sites" is selected.
 */
export function SiteChoice({
  idPrefix,
  sites,
  allSites = true,
  chosen = [],
}: {
  idPrefix: string;
  sites: Pick<SiteSummary, 'id' | 'name' | 'url'>[];
  allSites?: boolean;
  chosen?: string[];
}) {
  return (
    <fieldset className="site-choice">
      <legend>Which sites</legend>
      <label className="site-choice-option">
        <input type="radio" name="sites" value="all" defaultChecked={allSites} />
        All sites, including ones added later
      </label>
      <label className="site-choice-option">
        <input type="radio" name="sites" value="chosen" defaultChecked={!allSites} disabled={sites.length === 0} />
        Only these sites
      </label>
      {sites.length > 0 && (
        <ul className="site-choice-list">
          {sites.map((site) => (
            <li key={site.id}>
              <label htmlFor={`${idPrefix}-${site.id}`}>
                <input
                  id={`${idPrefix}-${site.id}`}
                  type="checkbox"
                  name="site_id"
                  value={site.id}
                  defaultChecked={chosen.includes(site.id)}
                />
                <span>
                  {site.name}
                  <span className="muted"> {site.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

/** "All sites", or the chosen sites by name. */
export function channelSitesLabel(
  channel: { all_sites: boolean; site_ids: string[] },
  sites: Pick<SiteSummary, 'id' | 'name'>[],
): string {
  if (channel.all_sites) return 'All sites';
  const names = sites.filter((s) => channel.site_ids.includes(s.id)).map((s) => s.name);
  if (names.length === 0) return 'No sites';
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}
