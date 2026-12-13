import type { RangeKey } from './types';

export const TIME_ZONE = process.env.DASHBOARD_TIMEZONE || 'UTC';

/** First letter of a site's name, for its avatar. */
export function initialOf(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase();
}

export const RANGES: { key: RangeKey; label: string; ms: number }[] = [
  { key: '1h', label: '1 hour', ms: 60 * 60_000 },
  { key: '24h', label: '24 hours', ms: 24 * 60 * 60_000 },
  { key: '7d', label: '7 days', ms: 7 * 24 * 60 * 60_000 },
  { key: '30d', label: '30 days', ms: 30 * 24 * 60 * 60_000 },
];

export function parseRange(value: string | undefined): RangeKey {
  return RANGES.some((r) => r.key === value) ? (value as RangeKey) : '24h';
}

export function rangeLabel(key: RangeKey): string {
  return RANGES.find((r) => r.key === key)?.label ?? '24 hours';
}

export function fmtMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '–';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

export function fmtPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined) return '–';
  if (pct >= 99.995) return '100%';
  return `${pct.toFixed(pct >= 99 ? 2 : 1)}%`;
}

export function fmtCls(value: number | null | undefined): string {
  if (value === null || value === undefined) return '–';
  return value.toFixed(2);
}

export function fmtInt(value: number): string {
  return new Intl.NumberFormat('en-GB').format(value);
}

export function fmtDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
  return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`;
}

const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function fmtDateTime(value: string | number): string {
  return dateTimeFormat.format(new Date(value));
}

export function timeAgo(value: string | null): string {
  if (!value) return 'never';
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/** example.com/path instead of https://example.com/path/ */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}
