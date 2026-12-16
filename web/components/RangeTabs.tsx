import Link from 'next/link';
import { RANGES } from '@/lib/format';
import type { RangeKey } from '@/lib/types';

/** Keeps the open site tab when the range changes. */
export function RangeTabs({ siteId, current, tab }: { siteId: string; current: RangeKey; tab?: string }) {
  const tabParam = tab && tab !== 'overview' ? `&tab=${tab}` : '';
  return (
    <nav className="segmented" aria-label="Time range">
      {RANGES.map((range) => (
        <Link
          key={range.key}
          href={`/sites/${siteId}?range=${range.key}${tabParam}`}
          aria-current={range.key === current ? 'true' : undefined}
          scroll={false}
        >
          {range.label}
        </Link>
      ))}
    </nav>
  );
}
