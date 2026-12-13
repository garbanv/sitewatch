import { fmtDateTime } from '@/lib/format';
import { ChartFrame, type ChartPoint } from './ChartFrame';

interface Props {
  id: string;
  points: { t: string; v: number | null }[];
  /** Left and right edge of the chart, as epoch milliseconds. */
  from: number;
  to: number;
  bucketMs: number;
  format: (value: number) => string;
  /** Describes the chart for screen readers, e.g. "Response time". */
  label: string;
  threshold?: number;
}

const W = 640;
const H = 176;
const PAD_TOP = 10;
const PAD_BOTTOM = 2;

/** A dependency-free SVG area chart. Gaps in the data are left as gaps. */
export function LineChart({ id, points, from, to, bucketMs, format, label, threshold }: Props) {
  const data = points
    .filter((p): p is { t: string; v: number } => p.v !== null)
    .map((p) => ({ x: Date.parse(p.t) + bucketMs / 2, v: p.v }))
    .sort((a, b) => a.x - b.x);

  if (data.length === 0) {
    return <p className="empty-inline">No data in this period yet.</p>;
  }

  const peak = Math.max(...data.map((d) => d.v));
  const low = Math.min(...data.map((d) => d.v));
  const ceiling = Math.max(peak, threshold ?? 0, 1) * 1.12;
  const base = H - PAD_BOTTOM;

  const x = (t: number) => Math.min(W, Math.max(0, ((t - from) / (to - from)) * W));
  const y = (v: number) => base - (v / ceiling) * (base - PAD_TOP);

  // Split into runs so a missing stretch of data is not drawn as a straight line
  const runs: { x: number; v: number }[][] = [];
  for (const point of data) {
    const run = runs[runs.length - 1];
    const previous = run?.[run.length - 1];
    if (run && previous && point.x - previous.x <= bucketMs * 2.5) run.push(point);
    else runs.push([point]);
  }

  const path = (r: { x: number; v: number }[]) =>
    r.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.x).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ');
  const multi = runs.filter((r) => r.length > 1);
  const singles = runs.filter((r) => r.length === 1).map((r) => r[0]!);

  const hover: ChartPoint[] = data.map((d) => ({
    x: (x(d.x) / W) * 100,
    y: (y(d.v) / H) * 100,
    when: fmtDateTime(d.x),
    value: format(d.v),
  }));

  const gradient = `fade-${id}`;

  return (
    <figure className="chart">
      <ChartFrame points={hover}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${label}: lowest ${format(low)}, highest ${format(peak)}`}>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="stop-top" />
              <stop offset="1" className="stop-bottom" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} className="chart-grid" x1={0} x2={W} y1={base - f * (base - PAD_TOP)} y2={base - f * (base - PAD_TOP)} />
          ))}
          <line className="chart-base" x1={0} x2={W} y1={base} y2={base} />
          {threshold !== undefined && <line className="chart-threshold" x1={0} x2={W} y1={y(threshold)} y2={y(threshold)} />}
          {multi.map((r, i) => (
            <path
              key={`a${i}`}
              d={`${path(r)} L${x(r[r.length - 1]!.x).toFixed(1)} ${base} L${x(r[0]!.x).toFixed(1)} ${base} Z`}
              fill={`url(#${gradient})`}
            />
          ))}
          {multi.map((r, i) => (
            <path key={`l${i}`} className="chart-line" d={path(r)} />
          ))}
          {singles.map((p) => (
            <path key={p.x} className="chart-dotpath" d={`M${x(p.x)} ${y(p.v)} h0.01`} />
          ))}
        </svg>
      </ChartFrame>
      <div className="chart-axis">
        <span>{fmtDateTime(from)}</span>
        <span>
          Low {format(low)} · High {format(peak)}
        </span>
        <span>Now</span>
      </div>
      {threshold !== undefined && (
        <div className="chart-legend">
          <i /> Alert threshold, {format(threshold)}
        </div>
      )}
    </figure>
  );
}
