/** Where a page check's time went, in milliseconds; null for phases that didn't happen. */
export interface PhaseTimings {
  redirect_ms: number | null;
  dns_ms: number | null;
  connect_ms: number | null;
  tls_ms: number | null;
  wait_ms: number | null;
  download_ms: number | null;
  render_ms: number | null;
}

export type PhaseKey = keyof PhaseTimings;

/** In the order they happen. `slot` picks the color, fixed per phase so it never shifts. */
export const PHASES: { key: PhaseKey; label: string; hint: string; slot: number; stalled: string }[] = [
  { key: 'redirect_ms', label: 'Redirects', hint: 'Following redirects to the final address', slot: 1, stalled: 'following redirects' },
  { key: 'dns_ms', label: 'DNS', hint: 'Looking up the address', slot: 2, stalled: 'looking up the address (DNS)' },
  { key: 'connect_ms', label: 'Connect', hint: 'Opening the connection', slot: 3, stalled: 'opening the connection' },
  { key: 'tls_ms', label: 'TLS', hint: 'Setting up HTTPS', slot: 4, stalled: 'setting up HTTPS (TLS)' },
  { key: 'wait_ms', label: 'Server wait', hint: 'Until the first byte of the answer', slot: 5, stalled: 'waiting for the server to answer' },
  { key: 'download_ms', label: 'Download', hint: 'Receiving the page', slot: 6, stalled: 'downloading the page' },
  { key: 'render_ms', label: 'Rendering', hint: 'Browser checks: until the page was ready', slot: 7, stalled: 'rendering the page' },
];

export function phaseTotal(t: PhaseTimings): number {
  return PHASES.reduce((sum, p) => sum + (t[p.key] ?? 0), 0);
}

/**
 * For a failed check, the phase it stopped in: the one after the last phase that finished.
 * Null when every phase finished (the check failed on its content or status, not on time).
 */
export function stalledPhase(t: PhaseTimings, isTls: boolean): string | null {
  const order: PhaseKey[] = ['dns_ms', 'connect_ms', ...(isTls ? (['tls_ms'] as PhaseKey[]) : []), 'wait_ms', 'download_ms'];
  if (order.every((k) => t[k] === null)) return null; // never got as far as a request
  const next = order.find((k) => t[k] === null);
  return next ? PHASES.find((p) => p.key === next)!.stalled : null;
}
