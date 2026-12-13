import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name} (see .env.example)`);
  return value;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) throw new Error(`Environment variable ${name} must be an integer`);
  return parsed;
}

const port = int('PORT', 4000);

export const config = {
  port,
  databaseUrl: required('DATABASE_URL'),
  adminToken: required('ADMIN_TOKEN'),
  publicUrl: (process.env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
  alertWebhookUrl: process.env.ALERT_WEBHOOK_URL || null,
  /** Address of the Next.js dashboard; notifications link to the site's page there when set */
  dashboardUrl: (process.env.DASHBOARD_URL || '').replace(/\/+$/, '') || null,
  failureThreshold: Math.max(1, int('FAILURE_THRESHOLD', 2)),
  retentionDays: Math.max(1, int('RETENTION_DAYS', 30)),
  alertOnNewErrors: process.env.ALERT_ON_NEW_ERRORS === 'true',
  schedulerTickMs: int('SCHEDULER_TICK_MS', 5000),
  maxConcurrentChecks: int('MAX_CONCURRENT_CHECKS', 20),
  /** Each browser check runs a Chromium tab, so keep this low on small machines */
  maxBrowserChecks: Math.max(1, int('MAX_BROWSER_CHECKS', 2)),
};
