import { BellRing } from 'lucide-react';
import Link from 'next/link';
import { addExistingSiteNotification, createSiteNotification, setSiteNotification } from '@/app/actions';
import { timeAgo } from '@/lib/format';
import type { SiteChannel } from '@/lib/types';

function Delivery({ channel }: { channel: SiteChannel }) {
  if (!channel.enabled) return <div className="muted">Paused, so nothing is sent for now.</div>;
  if (channel.last_error) return <div className="endpoint-error">Last message failed: {channel.last_error}</div>;
  if (channel.last_sent_at) return <div className="muted">Last message sent {timeAgo(channel.last_sent_at)}</div>;
  return <div className="muted">Nothing sent yet</div>;
}

/** The Discord channels told when this site goes down. Admins add and remove them here. */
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
  const mine = channels.filter((c) => c.covers_site);
  // Channels for chosen sites that this site doesn't use yet, offered only when adding one
  const others = channels.filter((c) => !c.covers_site && !c.all_sites);
  const live = mine.filter((c) => c.enabled).length;

  return (
    <>
      <section className="card" aria-labelledby="site-notifications" id="notifications">
        <div className="card-head">
          <div>
            <h2 id="site-notifications">Notifications</h2>
            <p>
              {mine.length === 0
                ? `No one is told when ${siteName} goes down yet.`
                : live === 0
                  ? `Every channel for ${siteName} is paused, so no one is told when it goes down.`
                  : `Told when ${siteName} goes down, which page, API or collection failed, and when it is back up.`}
            </p>
          </div>
        </div>

        {mine.length === 0 ? (
          <div className="empty">
            <span className="empty-icon">
              <BellRing aria-hidden="true" />
            </span>
            <p>{isAdmin ? 'Add a Discord channel below.' : 'An admin can add a Discord channel for this site.'}</p>
          </div>
        ) : (
          <div className="table-wrap" role="region" aria-label={`Notification channels for ${siteName}`} tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Discord channel</th>
                  {isAdmin && (
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {mine.map((channel) => (
                  <tr key={channel.id}>
                    <td>
                      <strong>{channel.name}</strong>
                      {channel.all_sites && <span className="muted"> · alerts for every site</span>}
                      <Delivery channel={channel} />
                    </td>
                    {isAdmin && (
                      <td className="r">
                        {channel.all_sites ? (
                          <Link href="/notifications" className="muted">
                            Change on the Notifications page
                          </Link>
                        ) : (
                          <form action={setSiteNotification.bind(null, siteId, channel.id, false)}>
                            <button
                              type="submit"
                              className="btn btn-secondary btn-sm"
                              aria-label={`Remove ${channel.name} from ${siteName}`}
                            >
                              Remove from this site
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
      </section>

      {isAdmin && (
        <section className="card" aria-labelledby="add-site-channel">
          <div className="card-head">
            <div>
              <h2 id="add-site-channel">Add a Discord channel</h2>
              <p>
                In Discord, open the channel&apos;s settings, then <strong>Integrations → Webhooks → New Webhook</strong>,
                and choose <strong>Copy Webhook URL</strong>. Only {siteName} will send alerts to it.
              </p>
            </div>
          </div>
          <form action={createSiteNotification.bind(null, siteId)}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="sn-name">Name</label>
                <input id="sn-name" name="name" required maxLength={100} autoComplete="off" placeholder="#alerts" />
              </div>
              <div className="field">
                <label htmlFor="sn-url">Webhook URL</label>
                <input
                  id="sn-url"
                  name="webhook_url"
                  type="url"
                  required
                  autoComplete="off"
                  placeholder="https://discord.com/api/webhooks/…"
                />
                <span className="hint">Kept secret: it is never shown in full again.</span>
              </div>
            </div>
            <div className="card-foot">
              <button type="submit" className="btn btn-primary">
                Add and send a test
              </button>
            </div>
          </form>
          {others.length > 0 && (
            <details className="site-channel-reuse">
              <summary>Or use a channel you already have</summary>
              <form action={addExistingSiteNotification.bind(null, siteId)} className="inline-form">
                <label htmlFor="sn-existing" className="sr-only">
                  Channel
                </label>
                <select id="sn-existing" name="channel_id" required defaultValue="">
                  <option value="" disabled>
                    Choose a channel
                  </option>
                  {others.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn btn-secondary">
                  Add to this site
                </button>
              </form>
            </details>
          )}
        </section>
      )}
    </>
  );
}
