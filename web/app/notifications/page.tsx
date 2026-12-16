import type { Metadata } from 'next';
import { BellRing } from 'lucide-react';
import { Notice } from '@/components/Notice';
import { channelSitesLabel, SiteChoice } from '@/components/SiteChoice';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { requireAdmin } from '@/lib/session';
import type { NotificationChannel } from '@/lib/types';
import {
  createNotification,
  deleteNotification,
  setNotificationEnabled,
  testNotification,
  updateNotificationSites,
  updateNotificationWebhook,
} from '../actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Notifications' };

function ChannelStatus({ channel }: { channel: NotificationChannel }) {
  if (!channel.enabled) return <span className="badge badge-paused">Paused</span>;
  if (channel.last_error) {
    return (
      <>
        <span className="badge badge-down">Failing</span>
        <div className="endpoint-error">{channel.last_error}</div>
      </>
    );
  }
  if (channel.last_sent_at) {
    return (
      <>
        <span className="badge badge-up">Working</span>
        <div className="muted">Last sent {timeAgo(channel.last_sent_at)}</div>
      </>
    );
  }
  return <span className="badge badge-unknown">Nothing sent yet</span>;
}

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  await requireAdmin();
  const { error, saved } = await searchParams;
  const [channels, sites] = await Promise.all([api.notifications(), api.listSites()]);

  return (
    <main className="stack">
      <div className="page-head">
        <div>
          <h1>Notifications</h1>
          <p className="sub">
            Get a Discord message when a site goes down, naming the site and each page, API or collection that failed,
            another if more of it fails during the outage, and one when it is back up. Each channel can cover all sites or
            only the ones you choose.
          </p>
        </div>
      </div>

      <Notice error={error} saved={saved} />

      <section className="card" aria-labelledby="channels">
        <div className="card-head">
          <div>
            <h2 id="channels">Discord channels</h2>
            <p>
              {channels.length === 0
                ? 'None yet. Add one below.'
                : `${channels.length} ${channels.length === 1 ? 'channel' : 'channels'}`}
            </p>
          </div>
        </div>
        {channels.length === 0 ? (
          <div className="empty">
            <span className="empty-icon">
              <BellRing aria-hidden="true" />
            </span>
            <p>No one is told when a site goes down yet.</p>
          </div>
        ) : (
          <div className="table-wrap" role="region" aria-label="Discord channels" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Sites</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {channels.map((channel) => (
                  <tr key={channel.id}>
                    <td>
                      <strong>{channel.name}</strong>
                      <div className="muted">{channel.webhook_hint}</div>
                      <details className="channel-replace">
                        <summary>Replace webhook</summary>
                        <form action={updateNotificationWebhook.bind(null, channel.id)} className="inline-form">
                          <label htmlFor={`hook-${channel.id}`} className="sr-only">
                            New webhook address for {channel.name}
                          </label>
                          <input
                            id={`hook-${channel.id}`}
                            name="webhook_url"
                            type="url"
                            required
                            autoComplete="off"
                            placeholder="https://discord.com/api/webhooks/…"
                          />
                          <button type="submit" className="btn btn-secondary btn-sm">
                            Save
                          </button>
                        </form>
                      </details>
                    </td>
                    <td>
                      {channelSitesLabel(channel, sites)}
                      <details className="channel-replace">
                        <summary>Choose sites</summary>
                        <form action={updateNotificationSites.bind(null, channel.id)}>
                          <SiteChoice
                            idPrefix={`cs-${channel.id}`}
                            sites={sites}
                            allSites={channel.all_sites}
                            chosen={channel.site_ids}
                          />
                          <button type="submit" className="btn btn-secondary btn-sm">
                            Save sites
                          </button>
                        </form>
                      </details>
                    </td>
                    <td>
                      <ChannelStatus channel={channel} />
                    </td>
                    <td className="r">
                      <div className="inline-form channel-actions">
                        <form action={testNotification.bind(null, channel.id)}>
                          <button type="submit" className="btn btn-secondary btn-sm">
                            Send test
                          </button>
                        </form>
                        <form action={setNotificationEnabled.bind(null, channel.id, !channel.enabled)}>
                          <button type="submit" className="btn btn-secondary btn-sm">
                            {channel.enabled ? 'Pause' : 'Resume'}
                          </button>
                        </form>
                        <form action={deleteNotification.bind(null, channel.id)}>
                          <button type="submit" className="btn btn-danger btn-sm">
                            Delete
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="add-channel">
        <div className="card-head">
          <div>
            <h2 id="add-channel">Add a Discord channel</h2>
            <p>
              In Discord, open the channel&apos;s settings, then <strong>Integrations → Webhooks → New Webhook</strong>,
              and choose <strong>Copy Webhook URL</strong>.
            </p>
          </div>
        </div>
        <form action={createNotification}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="n-name">Name</label>
              <input id="n-name" name="name" required maxLength={100} autoComplete="off" placeholder="#alerts" />
            </div>
            <div className="field">
              <label htmlFor="n-url">Webhook URL</label>
              <input
                id="n-url"
                name="webhook_url"
                type="url"
                required
                autoComplete="off"
                placeholder="https://discord.com/api/webhooks/…"
              />
              <span className="hint">Kept secret: it is never shown in full again.</span>
            </div>
            <div className="field field-wide">
              <SiteChoice idPrefix="n-site" sites={sites} />
            </div>
          </div>
          <div className="card-foot">
            <button type="submit" className="btn btn-primary">
              Add and send a test
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
