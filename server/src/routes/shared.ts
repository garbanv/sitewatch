import type { Request } from 'express';
import { query } from '../db.js';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RANGES = {
  '1h': { interval: '1 hour', bucket: '1 minute', bucketMs: 60_000 },
  '24h': { interval: '24 hours', bucket: '15 minutes', bucketMs: 15 * 60_000 },
  '7d': { interval: '7 days', bucket: '1 hour', bucketMs: 60 * 60_000 },
  '30d': { interval: '30 days', bucket: '6 hours', bucketMs: 6 * 60 * 60_000 },
} as const;
type RangeKey = keyof typeof RANGES;

export function rangeOf(req: Request) {
  const raw = req.query.range;
  const key: RangeKey = typeof raw === 'string' && Object.hasOwn(RANGES, raw) ? (raw as RangeKey) : '24h';
  return { key, ...RANGES[key] };
}

/** Makes the next scheduler tick check the site (and its endpoints, pages and collections) right away. */
export async function checkSoon(siteId: string): Promise<void> {
  await query('UPDATE sites SET last_checked_at = NULL WHERE id = $1', [siteId]);
}
