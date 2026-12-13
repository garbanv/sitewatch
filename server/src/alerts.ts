import { config } from './config.js';

/**
 * Logs the alert and, if ALERT_WEBHOOK_URL is set, POSTs it as JSON.
 * The payload carries both `text` (Slack, Mattermost) and `content` (Discord).
 */
export async function sendAlert(title: string, details?: string): Promise<void> {
  const text = details ? `${title}\n${details}` : title;
  console.log(`[alert] ${text.replace(/\n/g, ' | ')}`);

  if (!config.alertWebhookUrl) return;
  try {
    const res = await fetch(config.alertWebhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, content: text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`[alert] webhook responded with HTTP ${res.status}`);
  } catch (err) {
    console.error('[alert] webhook request failed:', err instanceof Error ? err.message : err);
  }
}
