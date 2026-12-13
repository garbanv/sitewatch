import Link from 'next/link';
import { RANGES } from '@/lib/format';
import type { RangeKey } from '@/lib/types';

export function RangeTabs({ siteId, current }: { siteId: string; current: RangeKey }) {
  return (
    <nav className="segmented" aria-label="Time range">
      {RANGES.map((range) => (
        <Link
          key={range.key}
          href={`/sites/${siteId}?range=${range.key}`}
          aria-current={range.key === current ? 'true' : undefined}
          scroll={false}
        >
          {range.label}
        </Link>
      ))}
    </nav>
  );
}
