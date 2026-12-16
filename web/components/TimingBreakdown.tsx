import { fmtDateTime, fmtMs } from '@/lib/format';
import { PHASES, phaseTotal, type PhaseTimings } from '@/lib/phases';

interface Props {
  /** Averages over passing checks in the period */
  average: PhaseTimings & { samples: number };
  latest: (PhaseTimings & { checked_at: string; ok: boolean }) | null;
  period: string;
}

/**
 * Where a page check's time goes: a thin segmented bar for the period's average and one for the
 * latest check, with a table that carries every value (the bars alone never have to be read).
 */
export function TimingBreakdown({ average, latest, period }: Props) {
  const shown = PHASES.filter((p) => (average[p.key] ?? 0) > 0 || (latest?.[p.key] ?? 0) > 0);
  if (average.samples === 0 && !latest) return null;
  const avgTotal = phaseTotal(average);
  const latestTotal = latest ? phaseTotal(latest) : 0;

  return (
    <div>
      <h3 className="card-title">Where the time goes</h3>
      <div className="phase-bars">
        {average.samples > 0 && (
          <PhaseBar label={`Average over the last ${period}`} total={avgTotal} timings={average} />
        )}
        {latest && (
          <PhaseBar
            label={`Latest check, ${fmtDateTime(latest.checked_at)}${latest.ok ? '' : ' (failed)'}`}
            total={latestTotal}
            timings={latest}
          />
        )}
      </div>
      <div className="table-wrap" role="region" aria-label="Time per phase" tabIndex={0}>
        <table className="table phase-table">
          <thead>
            <tr>
              <th scope="col">Phase</th>
              <th scope="col" className="r">
                Average
              </th>
              <th scope="col" className="r">
                Latest
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.key}>
                <td>
                  <span className="phase-name">
                    <span className="phase-swatch" style={{ background: `var(--phase-${p.slot})` }} aria-hidden="true" />
                    <span>
                      {p.label}
                      <span className="phase-hint">{p.hint}</span>
                    </span>
                  </span>
                </td>
                <td className="r">{fmtMs(average.samples > 0 ? average[p.key] : null)}</td>
                <td className="r">{fmtMs(latest?.[p.key] ?? null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pulse-caption">
        Every check opens a new connection, so DNS, connect and TLS are paid each time, as for a first-time visitor.
        {average.render_ms !== null && ' Rendering is measured by browser checks: from the end of the HTML download until the page was ready.'}
      </p>
    </div>
  );
}

export function PhaseBar({ label, total, timings, compact = false }: { label: string; total: number; timings: PhaseTimings; compact?: boolean }) {
  const parts = PHASES.map((p) => ({ ...p, v: timings[p.key] ?? 0 })).filter((p) => p.v > 0);
  const description = `${label}: ${fmtMs(total)} in all. ${parts.map((p) => `${p.label} ${fmtMs(p.v)}`).join(', ')}.`;
  return (
    <div className="phase-bar-row">
      {!compact && (
      <div className="phase-bar-head">
        <span>{label}</span>
        <span className="phase-total">{fmtMs(total)}</span>
      </div>
      )}
      <div className="phase-bar" role="img" aria-label={description}>
        {parts.map((p) => (
          <span
            key={p.key}
            className="phase-seg"
            style={{ flexGrow: p.v, background: `var(--phase-${p.slot})` }}
            title={`${p.label}: ${fmtMs(p.v)} (${Math.round((p.v / total) * 100)}%)`}
          />
        ))}
      </div>
    </div>
  );
}
