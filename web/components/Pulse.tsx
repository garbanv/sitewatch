import type { Slot } from '@/lib/slots';

function tickClass(slot: Slot): string {
  if (slot.total === 0) return 'tick-none';
  if (slot.ok === slot.total) return 'tick-ok';
  if (slot.ok === 0) return 'tick-down';
  return 'tick-partial';
}

/**
 * One tick per time slot, oldest on the left. Height as well as colour changes with the result:
 * healthy slots are short, failing slots are full height.
 */
export function Pulse({ slots, summary, large = false }: { slots: Slot[]; summary: string; large?: boolean }) {
  return (
    <div className={large ? 'pulse pulse-large' : 'pulse'} role="img" aria-label={summary}>
      {slots.map((slot) => (
        <span key={slot.start} className={`tick ${tickClass(slot)}`} title={slot.label} />
      ))}
    </div>
  );
}

export function pulseSummary(slots: Slot[], period: string): string {
  const failing = slots.filter((s) => s.total > 0 && s.ok < s.total).length;
  if (slots.every((s) => s.total === 0)) return `No checks in the last ${period}`;
  if (failing === 0) return `No failed checks in the last ${period}`;
  return `${failing} of ${slots.length} periods in the last ${period} had failed checks`;
}
