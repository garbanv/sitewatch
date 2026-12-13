import { THRESHOLDS, type Metric } from '@/lib/vitals';

/** A bar split into good / needs work / poor zones with a marker at the measured value. */
export function Meter({ metric, value }: { metric: Metric; value: number | null }) {
  const [good, poor] = THRESHOLDS[metric];
  const max = poor * 1.6;
  const pct = (n: number) => `${(n / max) * 100}%`;
  return (
    <div className="meter" aria-hidden="true">
      <span className="meter-zone meter-good" style={{ width: pct(good) }} />
      <span className="meter-zone meter-mid" style={{ width: pct(poor - good) }} />
      <span className="meter-zone meter-poor" style={{ flex: 1 }} />
      {value !== null && <span className="meter-marker" style={{ left: pct(Math.min(value, max)) }} />}
    </div>
  );
}
