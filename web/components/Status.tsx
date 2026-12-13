import { CircleCheck, CircleOff, Hourglass, OctagonAlert, Turtle, type LucideIcon } from 'lucide-react';
import type { PerfState, SiteStatus } from '@/lib/types';

export type Health = 'up' | 'slow' | 'down' | 'unknown' | 'paused';

const LABELS: Record<Health, string> = {
  up: 'Up',
  slow: 'Up, but slow',
  down: 'Down',
  unknown: 'Waiting for first check',
  paused: 'Paused',
};

export const TONE: Record<Health, string> = {
  up: 'tone-up',
  slow: 'tone-warn',
  down: 'tone-down',
  unknown: 'tone-idle',
  paused: 'tone-idle',
};

export const HEALTH_ICON: Record<Health, LucideIcon> = {
  up: CircleCheck,
  slow: Turtle,
  down: OctagonAlert,
  unknown: Hourglass,
  paused: CircleOff,
};

export function healthOf(site: { enabled: boolean; status: SiteStatus; perf_state: PerfState }): Health {
  if (!site.enabled) return 'paused';
  if (site.status === 'down') return 'down';
  if (site.status === 'unknown') return 'unknown';
  return site.perf_state === 'slow' ? 'slow' : 'up';
}

/** Colour, dot shape and a word all carry the state, so it never depends on colour alone. */
export function StatusBadge({ health }: { health: Health }) {
  return (
    <span className={`badge badge-${health}`}>
      <span className="badge-dot" aria-hidden="true" />
      {LABELS[health]}
    </span>
  );
}

export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  return (
    <span className={large ? 'avatar avatar-lg' : 'avatar'} aria-hidden="true">
      {(name.trim()[0] ?? '?').toUpperCase()}
    </span>
  );
}
