import { config } from './config.js';
import { query } from './db.js';

/** A notification channel as stored. `webhook_url` is secret and never leaves the server whole. */
export interface NotificationChannel {
  id: string;
  name: string;
  kind: 'discord';
  webhook_url: string;
  events: string[];
  enabled: boolean;
  last_sent_at: Date | null;
  last_error: string | null;
  created_at: Date;
}

export interface SiteRef {
  id: string;
  name: string;
  url: string;
}

export type SiteStatusAlert =
  | { type: 'down'; site: SiteRef; reasons: string[]; startedAt: Date }
  | { type: 'up'; site: SiteRef; downtime: string | null };

// Only Discord's own webhook addresses are accepted. Besides catching typos, this keeps the
// dashboard from making the server send requests to arbitrary hosts.
const DISCORD_WEBHOOK =
  /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d{5,30}\/[A-Za-z0-9_-]{20,200}$/;

export function isDiscordWebhook(url: string): boolean {
  return DISCORD_WEBHOOK.test(url);
}

/** "discord.com/api/webhooks/1234567890/••••Ab3x": enough to recognise it, not enough to use it. */
export function maskWebhook(url: string): string {
  const match = /^https:\/\/([^/]+)\/api(?:\/v\d+)?\/webhooks\/(\d+)\/(.+)$/.exec(url);
  if (!match) return '••••';
  return `${match[1]}/api/webhooks/${match[2]}/••••${match[3].slice(-4)}`;
}

// ---- Discord messages -----------------------------------------------------------------------

const COLOR = { down: 0xe5484d, up: 0x30a46c, test: 0x06b6d4 };

const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

/** Puts text in a code block so error messages show as written and can't ping anyone. */
const codeBlock = (value: string, max: number) => `\`\`\`\n${clip(value.replace(/`/g, "'"), max - 8)}\n\`\`\``;

function siteLink(site: SiteRef): string | undefined {
  return config.dashboardUrl ? `${config.dashboardUrl}/sites/${site.id}` : undefined;
}

interface DiscordEmbed {
  title: string;
  url?: string;
  description?: string;
  color: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  timestamp: string;
  footer: { text: string };
}

function siteStatusEmbed(alert: SiteStatusAlert): DiscordEmbed {
  const { site } = alert;
  const base = { url: siteLink(site), timestamp: new Date().toISOString(), footer: { text: 'SiteWatch' } };
  if (alert.type === 'down') {
    const errors = alert.reasons.length > 0 ? alert.reasons.join('\n') : 'Check failed';
    return {
      ...base,
      title: clip(`🔴 ${site.name} is down`, 256),
      color: COLOR.down,
      fields: [
        { name: 'Site', value: clip(site.name, 1024), inline: true },
        { name: 'Address', value: clip(site.url, 1024), inline: true },
        // Discord renders this in each reader's own time zone, e.g. "today at 14:02 (3 minutes ago)"
        { name: 'Since', value: `<t:${Math.floor(alert.startedAt.getTime() / 1000)}:f> (<t:${Math.floor(alert.startedAt.getTime() / 1000)}:R>)`, inline: true },
        { name: alert.reasons.length > 1 ? 'Errors' : 'Error', value: codeBlock(errors, 1024) },
      ],
    };
  }
  return {
    ...base,
    title: clip(`✅ ${site.name} is back up`, 256),
    color: COLOR.up,
    fields: [
      { name: 'Site', value: clip(site.name, 1024), inline: true },
      { name: 'Address', value: clip(site.url, 1024), inline: true },
      ...(alert.downtime ? [{ name: 'Down for', value: alert.downtime, inline: true }] : []),
    ],
  };
}

/** Posts to a Discord webhook. Returns null on success, or what went wrong. */
async function postDiscord(webhookUrl: string, embed: DiscordEmbed): Promise<string | null> {
  try {
    const res = await fetch(`${webhookUrl}?wait=true`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'SiteWatch', embeds: [embed], allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return null;
    let detail = '';
    try {
      const body = (await res.json()) as { message?: string };
      if (body.message) detail = `: ${body.message}`;
    } catch {
      // no JSON body
    }
    if (res.status === 401 || res.status === 404) return `Discord rejected the webhook (HTTP ${res.status}${detail}). It may have been deleted.`;
    return `Discord responded with HTTP ${res.status}${detail}`;
  } catch (err) {
    return `Could not reach Discord: ${err instanceof Error ? err.message : String(err)}`;
  }
}

async function deliver(channel: NotificationChannel, embed: DiscordEmbed): Promise<string | null> {
  const error = await postDiscord(channel.webhook_url, embed);
  if (error) console.error(`[notify] ${channel.name}: ${error}`);
  await query(
    error
      ? 'UPDATE notification_channels SET last_error = $2 WHERE id = $1'
      : 'UPDATE notification_channels SET last_sent_at = now(), last_error = NULL WHERE id = $1',
    error ? [channel.id, clip(error, 500)] : [channel.id],
  ).catch((err) => console.error('[notify] could not record delivery:', err instanceof Error ? err.message : err));
  return error;
}

/** Sends a site down / back up alert to every enabled channel that subscribes to it. Never throws. */
export async function notifySiteStatus(alert: SiteStatusAlert): Promise<void> {
  try {
    const channels = await query<NotificationChannel>(
      "SELECT * FROM notification_channels WHERE enabled AND 'site_down' = ANY(events) ORDER BY created_at",
    );
    if (channels.length === 0) return;
    const embed = siteStatusEmbed(alert);
    await Promise.all(channels.map((channel) => deliver(channel, embed)));
  } catch (err) {
    console.error('[notify] failed:', err instanceof Error ? err.message : err);
  }
}

/** Sends a sample message so an admin can see the channel works. Returns null on success. */
export async function sendTest(channel: NotificationChannel): Promise<string | null> {
  return deliver(channel, {
    title: '👋 SiteWatch test notification',
    description: `This channel will be told when a site goes down and when it is back up.\nSent from the **${clip(channel.name, 100)}** notification channel.`,
    color: COLOR.test,
    url: config.dashboardUrl ? `${config.dashboardUrl}/notifications` : undefined,
    timestamp: new Date().toISOString(),
    footer: { text: 'SiteWatch' },
  });
}
