import { fmtDateTime } from './format';

export interface Slot {
  start: number;
  total: number;
  ok: number;
  label: string;
}

/**
 * Lays bucketed check results onto a fixed row of time slots ending with the current bucket,
 * so periods with no data show up as gaps. The API buckets with date_bin anchored at
 * 2001-01-01 UTC, which lines up with multiples of the bucket size since the Unix epoch.
 */
export function buildSlots(
  rows: { t: string; total: number; ok: number }[],
  bucketMs: number,
  count: number,
  now: number = Date.now(),
): Slot[] {
  const byStart = new Map<number, { total: number; ok: number }>();
  for (const row of rows) byStart.set(Date.parse(row.t), { total: row.total, ok: row.ok });

  const lastStart = Math.floor(now / bucketMs) * bucketMs;
  const slots: Slot[] = [];
  for (let i = 0; i < count; i++) {
    const start = lastStart - (count - 1 - i) * bucketMs;
    const hit = byStart.get(start);
    const total = hit?.total ?? 0;
    const ok = hit?.ok ?? 0;
    const when = fmtDateTime(start);
    slots.push({
      start,
      total,
      ok,
      label: total === 0 ? `${when}: no checks` : `${when}: ${ok} of ${total} checks passed`,
    });
  }
  return slots;
}
