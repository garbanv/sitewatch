import type { SiteSummary } from '@/lib/types';

/** "Which sites": every site, or only the sites that turned this channel on from their own page. */
export function SiteChoice({ allSites = true }: { allSites?: boolean }) {
  return (
    <fieldset className="site-choice">
      <legend>Which sites</legend>
      <label className="site-choice-option">
        <input type="radio" name="sites" value="all" defaultChecked={allSites} />
        All sites, including ones added later
      </label>
      <label className="site-choice-option">
        <input type="radio" name="sites" value="chosen" defaultChecked={!allSites} />
        Only sites that turn it on, from each site&apos;s Notifications tab
      </label>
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
  if (names.length === 0) return 'No sites yet';
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}
