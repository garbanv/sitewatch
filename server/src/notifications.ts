import { config } from './config.js';
import { query } from './db.js';

/** A notification channel as stored. `webhook_url` is secret and never leaves the server whole. */
export interface NotificationChannel {
  id: string;
  name: string;
  kind: 'discord';
  webhook_url: string;
  events: string[];
  /** false: only the sites in notification_channel_sites */
  all_sites: boolean;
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

/** One part of a site that is failing: its own page, an extra page, an API endpoint or a collection. */
export interface FailingPart {
  kind: 'Page' | 'API' | 'Collection';
  name: string;
  /** What was checked, e.g. "GET example.com/api/orders" */
  address: string;
  error: string;
}

export type SiteStatusAlert =
  /** The site went down */
  | { type: 'down'; site: SiteRef; parts: FailingPart[]; startedAt: Date }
  /** The site was already down and more parts started failing */
  | { type: 'more'; site: SiteRef; parts: FailingPart[]; stillFailing: number; startedAt: Date }
  | { type: 'up'; site: SiteRef; downtime: string | null };

/** "API Orders: HTTP 500", the one-line form used in logs, incidents and plain webhooks. */
export function partLine(part: FailingPart): string {
  return `${part.kind} ${part.name}: ${part.error}`;
}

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

const COLOR = { down: 0xe5484d, more: 0xf59e0b, up: 0x30a46c, test: 0x06b6d4 };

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

// Discord allows 25 fields an embed; three go to site, address and time
const MAX_PART_FIELDS = 20;

const discordTime = (t: Date) => `<t:${Math.floor(t.getTime() / 1000)}:f> (<t:${Math.floor(t.getTime() / 1000)}:R>)`;

/** One field per failing part: "API · Orders" over its address and error. */
function partFields(parts: FailingPart[]): { name: string; value: string }[] {
  const shown = parts.slice(0, MAX_PART_FIELDS).map((part) => ({
    name: clip(`${part.kind} · ${part.name}`, 256),
    value: clip(`${clip(part.address, 300)}\n${codeBlock(part.error, 700)}`, 1024),
  }));
  const hidden = parts.length - shown.length;
  if (hidden > 0) shown.push({ name: `And ${hidden} more`, value: 'See the site in the dashboard.' });
  return shown;
}

function siteStatusEmbed(alert: SiteStatusAlert): DiscordEmbed {
  const { site } = alert;
  const base = { url: siteLink(site), timestamp: new Date().toISOString(), footer: { text: 'SiteWatch' } };
  const siteFields = [
    { name: 'Site', value: clip(site.name, 1024), inline: true },
    { name: 'Address', value: clip(site.url, 1024), inline: true },
  ];
  if (alert.type === 'down') {
    const count = alert.parts.length;
    return {
      ...base,
      title: clip(`🔴 ${site.name} is down`, 256),
      description: count > 1 ? `${count} parts are failing.` : undefined,
      color: COLOR.down,
      fields: [
        ...siteFields,
        // Discord renders this in each reader's own time zone, e.g. "today at 14:02 (3 minutes ago)"
        { name: 'Since', value: discordTime(alert.startedAt), inline: true },
        ...(count > 0 ? partFields(alert.parts) : [{ name: 'Error', value: codeBlock('Check failed', 1024) }]),
      ],
    };
  }
  if (alert.type === 'more') {
    const count = alert.parts.length;
    return {
      ...base,
      title: clip(`🟠 ${site.name}: ${count === 1 ? 'another part is' : `${count} more parts are`} failing`, 256),
      description: `The site is still down. ${alert.stillFailing} ${alert.stillFailing === 1 ? 'part is' : 'parts are'} failing in all.`,
      color: COLOR.more,
      fields: [...siteFields, { name: 'Down since', value: discordTime(alert.startedAt), inline: true }, ...partFields(alert.parts)],
    };
  }
  return {
    ...base,
    title: clip(`✅ ${site.name} is back up`, 256),
    color: COLOR.up,
    fields: [...siteFields, ...(alert.downtime ? [{ name: 'Down for', value: alert.downtime, inline: true }] : [])],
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

/**
 * Sends a site status alert to every enabled channel that subscribes to it and covers the site:
 * channels for all sites, and channels the site was chosen for. Never throws.
 */
export async function notifySiteStatus(alert: SiteStatusAlert): Promise<void> {
  try {
    const channels = await query<NotificationChannel>(
      `SELECT c.* FROM notification_channels c
       WHERE c.enabled AND 'site_down' = ANY(c.events)
         AND (c.all_sites OR EXISTS (
               SELECT 1 FROM notification_channel_sites s WHERE s.channel_id = c.id AND s.site_id = $1))
       ORDER BY c.created_at`,
      [alert.site.id],
    );
    if (channels.length === 0) return;
    const embed = siteStatusEmbed(alert);
    await Promise.all(channels.map((channel) => deliver(channel, embed)));
  } catch (err) {
    console.error('[notify] failed:', err instanceof Error ? err.message : err);
  }
}

/** Sends a sample message so an admin can see the channel works. Returns null on success. */
export async function sendTest(channel: NotificationChannel, siteNames: string[] = []): Promise<string | null> {
  const which = channel.all_sites
    ? 'a site'
    : siteNames.length > 0
      ? clip(siteNames.map((n) => `**${n}**`).join(', '), 1500)
      : 'one of its sites (none chosen yet)';
  return deliver(channel, {
    title: '👋 SiteWatch test notification',
    description: `This channel will be told when ${which} goes down, which page, API or collection failed, and when it is back up.\nSent from the **${clip(channel.name, 100)}** notification channel.`,
    color: COLOR.test,
    url: config.dashboardUrl ? `${config.dashboardUrl}/notifications` : undefined,
    timestamp: new Date().toISOString(),
    footer: { text: 'SiteWatch' },
  });
}
