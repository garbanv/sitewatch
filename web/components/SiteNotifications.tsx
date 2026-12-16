import { BellRing } from 'lucide-react';
import Link from 'next/link';
import { setSiteNotification } from '@/app/actions';
import { timeAgo } from '@/lib/format';
import type { SiteChannel } from '@/lib/types';

function Coverage({ channel }: { channel: SiteChannel }) {
  if (channel.all_sites) return <span className="badge badge-up">On, for all sites</span>;
  return channel.covers_site ? <span className="badge badge-up">On</span> : <span className="badge badge-unknown">Off</span>;
}

function Delivery({ channel }: { channel: SiteChannel }) {
  if (!channel.enabled) return <div className="muted">The channel is paused, so nothing is sent for now.</div>;
  if (channel.last_error) return <div className="endpoint-error">Last message failed: {channel.last_error}</div>;
  if (channel.last_sent_at) return <div className="muted">Last message sent {timeAgo(channel.last_sent_at)}</div>;
  return null;
}

/** Which Discord channels hear about this site going down, with a switch for each (admins only). */
export function SiteNotificationsCard({
  siteId,
  siteName,
  channels,
  isAdmin,
}: {
  siteId: string;
  siteName: string;
  channels: SiteChannel[];
  isAdmin: boolean;
}) {
  const reached = channels.filter((c) => c.covers_site && c.enabled).length;
  return (
    <section className="card" aria-labelledby="site-notifications" id="notifications">
      <div className="card-head">
        <div>
          <h2 id="site-notifications">Notifications</h2>
          <p>
            {channels.length === 0
              ? 'No Discord channels yet.'
              : reached === 0
                ? `No channel is told when ${siteName} goes down.`
                : `${reached} ${reached === 1 ? 'channel is' : 'channels are'} told when ${siteName} goes down, which page, API or collection failed, and when it is back up.`}
          </p>
        </div>
      </div>

      {channels.length === 0 ? (
        <div className="empty">
          <span className="empty-icon">
            <BellRing aria-hidden="true" />
          </span>
          <p>
            {isAdmin ? (
              <>
                Add a Discord channel on the <Link href="/notifications">Notifications</Link> page, then turn it on here.
              </>
            ) : (
              'An admin can add Discord channels on the Notifications page.'
            )}
          </p>
        </div>
      ) : (
        <div className="table-wrap" role="region" aria-label="Notification channels for this site" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Channel</th>
                <th scope="col">Alerts for this site</th>
                {isAdmin && (
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {channels.map((channel) => (
                <tr key={channel.id}>
                  <td>
                    <strong>{channel.name}</strong>
                    <Delivery channel={channel} />
                  </td>
                  <td>
                    <Coverage channel={channel} />
                  </td>
                  {isAdmin && (
                    <td className="r">
                      {channel.all_sites ? (
                        <Link href="/notifications" className="muted">
                          Change on the Notifications page
                        </Link>
                      ) : (
                        <form action={setSiteNotification.bind(null, siteId, channel.id, !channel.covers_site)}>
                          <button
                            type="submit"
                            className={`btn btn-sm ${channel.covers_site ? 'btn-secondary' : 'btn-primary'}`}
                            aria-label={`${channel.covers_site ? 'Turn off' : 'Turn on'} ${channel.name} for ${siteName}`}
                          >
                            {channel.covers_site ? 'Turn off' : 'Turn on'}
                          </button>
                        </form>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {isAdmin && channels.length > 0 && (
        <div className="card-foot">
          <p className="hint">
            Add channels, send tests or pause them on the <Link href="/notifications">Notifications</Link> page.
          </p>
        </div>
      )}
    </section>
  );
}
